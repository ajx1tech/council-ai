import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPacks } from "@/app/api/packs/route";
import { GET as getReplays } from "@/app/api/replays/route";
import { POST as postCouncilRun } from "@/app/api/council/run/route";
import * as engine from "@/lib/agents/engine";
import {
  PackIdSchema,
  RunEventSchema,
  RunRecordSchema,
  type RunEvent,
  type RunRecord,
} from "@/lib/contracts";
import { getPack } from "@/lib/packs";
import { getReplaySummaries } from "@/lib/replays";
import {
  constantTimeEqual,
  LiveConcurrencySemaphore,
  liveConcurrencySemaphore,
  liveRateLimiter,
  sanitizeScenario,
  SlidingWindowRateLimiter,
} from "@/lib/security";

const ORIGINAL_ENV = { ...process.env };

function buildSampleRecord(packId: "public-policy" | "healthcare-ops" | "supply-chain" = "public-policy"): RunRecord {
  const pack = getPack(packId);
  const scenario = pack.sampleScenarios[0];
  return RunRecordSchema.parse({
    runId: `test-run-${packId}`,
    packId,
    title: scenario.title,
    scenario: scenario.text,
    createdAt: "2026-12-04T00:00:00.000Z",
    events: [
      {
        type: "run_started",
        runId: `test-run-${packId}`,
        packId,
        scenario: scenario.text,
        mode: "live",
        ts: "2026-12-04T00:00:00.000Z",
      },
      {
        type: "plan_ready",
        plan: {
          decision_statement: "Evaluate phased vs upfront rollout",
          sub_questions: [
            "What is grid load?",
            "What is total cost?",
            "Who bears tariff risk?",
          ],
          success_criteria: [
            "Within budget cap",
            "Protects vulnerable riders",
            "Survives 2036 heatwaves",
          ],
          options_to_evaluate: [
            { name: "Option A", summary: "Phased rollout with solar microgrids" },
            { name: "Option B", summary: "Upfront purchase" },
          ],
          agent_focus: {
            analyst: "Quantify load",
            economist: "Model TCO",
            equity: "Check fare impact",
            operator: "Check procurement",
          },
        },
        meta: {
          provider: "gemini",
          model: "gemini-2.5-pro",
          latencyMs: 500,
          inputTokens: 100,
          outputTokens: 120,
          attempts: 1,
          fallbackFrom: null,
          estCostUsd: 0.001,
        },
      },
      {
        type: "agent_started",
        agent: "analyst",
        round: 1,
        tier: "fast",
      },
      {
        type: "agent_completed",
        agent: "analyst",
        round: 1,
        output: {
          agent: "analyst",
          round: 1,
          stance: "Phased deployment prevents feeder overload.",
          claims: [
            { claim: "Evening peak strains feeders", support: "evidence", confidence: 0.9 },
            { claim: "Solar buffering reduces grid draw", support: "inference", confidence: 0.8 },
          ],
          numbers: [{ label: "Capex", value: 180, unit: "INR Cr", basis: "scenario" }],
          recommendations: ["Deploy solar buffer"],
          concerns: ["2036 heat stress"],
        },
        meta: {
          provider: "groq",
          model: "llama-3.1-8b-instant",
          latencyMs: 250,
          inputTokens: 80,
          outputTokens: 90,
          attempts: 1,
          fallbackFrom: null,
          estCostUsd: 0.0002,
        },
      },
      {
        type: "critiques_ready",
        critiques: [
          {
            target: "analyst",
            issue: "Heatwave derating omitted",
            severity: "medium",
            horizon_2036_flag: true,
            suggested_test: "Test at 47C ambient",
          },
        ],
        meta: {
          provider: "gemini",
          model: "gemini-2.5-flash",
          latencyMs: 400,
          inputTokens: 110,
          outputTokens: 80,
          attempts: 1,
          fallbackFrom: null,
          estCostUsd: 0.0004,
        },
      },
      {
        type: "brief_ready",
        revision: 0,
        brief: {
          headline: "Adopt phased rollout with solar buffer",
          recommendation: {
            choice: "Option A",
            rationale: "Avoids feeder overload and preserves fares.",
          },
          options: [
            {
              name: "Option A",
              summary: "Phased rollout with solar microgrids",
              scores: { impact: 5, feasibility: 4, cost: 2, risk: 2, equity: 5 },
              weighted_score: 4.45,
            },
          ],
          confidence: {
            score: 84,
            drivers: ["Grid capacity limit"],
            would_change_if: ["DISCOM upgrades feeder early"],
          },
          key_risks: [
            {
              risk: "2036 thermal derating",
              likelihood: 4,
              severity: 4,
              mitigation: "Install 50C-rated transformers",
              owner: "Transport Engineer",
            },
          ],
          action_plan: {
            d30: ["Issue phased RFP"],
            d60: ["Contract solar buffer"],
            d90: ["Commission phase 1"],
          },
          dissent: [],
          assumptions: [{ text: "Grant expires in 18 months", kind: "evidence" }],
          kpis_to_track: ["Service coverage (%)"],
        },
        meta: {
          provider: "gemini",
          model: "gemini-2.5-pro",
          latencyMs: 600,
          inputTokens: 200,
          outputTokens: 220,
          attempts: 1,
          fallbackFrom: null,
          estCostUsd: 0.002,
        },
      },
      {
        type: "audit_ready",
        revision: 0,
        audit: {
          passed: true,
          grounding_score: 92,
          issues: [],
        },
        meta: {
          provider: "groq",
          model: "llama-3.3-70b-versatile",
          latencyMs: 350,
          inputTokens: 150,
          outputTokens: 70,
          attempts: 1,
          fallbackFrom: null,
          estCostUsd: 0.0003,
        },
      },
      {
        type: "run_completed",
        metrics: {
          totalLatencyMs: 2100,
          llmCalls: 5,
          inputTokens: 640,
          outputTokens: 580,
          estCostUsd: 0.0039,
          fallbacks: 0,
        },
      },
    ],
  });
}

async function readAllSSEEvents(response: Response): Promise<RunEvent[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events: RunEvent[] = [];

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith("data:")) {
            const raw = line.slice(5).trim();
            if (raw) {
              events.push(RunEventSchema.parse(JSON.parse(raw)));
            }
          }
        }
      }
    }
  })();

  // Advance fake timers if active until stream finishes
  if (vi.isFakeTimers()) {
    let finished = false;
    readPromise.finally(() => {
      finished = true;
    });
    for (let i = 0; i < 100 && !finished; i++) {
      await vi.advanceTimersByTimeAsync(1000);
    }
  }

  await readPromise;
  return events;
}

describe("Security utilities", () => {
  it("sanitizes HTML, scripts, and control characters while capping at 1500 chars", () => {
    const dirty =
      "<script>alert('xss')</script><b>Evaluate</b> heat >47°C\u0000\u0007 and <img src=x onerror=alert(1)> policy.";
    const clean = sanitizeScenario(dirty);
    expect(clean).not.toContain("<script>");
    expect(clean).not.toContain("alert('xss')");
    expect(clean).not.toContain("<b>");
    expect(clean).not.toContain("<img");
    expect(clean).toContain(">47°C");
    expect(clean).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);

    const longInput = "a".repeat(2000);
    expect(sanitizeScenario(longInput)).toHaveLength(1500);
  });

  it("performs constant-time comparison across matching, mismatched, and different-length inputs", () => {
    expect(constantTimeEqual("alpha-2036", "alpha-2036")).toBe(true);
    expect(constantTimeEqual("alpha-2036", "alpha-2037")).toBe(false);
    expect(constantTimeEqual("alpha-2036", "short")).toBe(false);
  });

  it("enforces sliding-window per-IP rate limits and window expiry", () => {
    const limiter = new SlidingWindowRateLimiter(1000);
    expect(limiter.check("1.2.3.4", 2, 100).allowed).toBe(true);
    expect(limiter.check("1.2.3.4", 2, 200).allowed).toBe(true);
    const blocked = limiter.check("1.2.3.4", 2, 300);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Different IP is unaffected
    expect(limiter.check("5.6.7.8", 2, 300).allowed).toBe(true);

    // After window slides past 100ms, slot frees up
    expect(limiter.check("1.2.3.4", 2, 1150).allowed).toBe(true);
  });

  it("enforces max 2 concurrent live runs in LiveConcurrencySemaphore", () => {
    const sem = new LiveConcurrencySemaphore(2);
    const r1 = sem.tryAcquire();
    const r2 = sem.tryAcquire();
    const r3 = sem.tryAcquire();
    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(r3).toBeNull();
    expect(sem.getActiveCount()).toBe(2);

    r1!();
    r1!(); // idempotent
    expect(sem.getActiveCount()).toBe(1);
    const r4 = sem.tryAcquire();
    expect(r4).not.toBeNull();
    r2!();
    r4!();
    expect(sem.getActiveCount()).toBe(0);
  });
});

describe("GET /api/packs and GET /api/replays", () => {
  it("GET /api/packs returns all 3 PACKS", async () => {
    const res = await getPacks();
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, { id: string }>;
    expect(Object.keys(data).sort()).toEqual([
      "healthcare-ops",
      "public-policy",
      "supply-chain",
    ]);
    for (const key of Object.keys(data)) {
      expect(PackIdSchema.safeParse(data[key].id).success).toBe(true);
    }
  });

  it("lists recorded replays with {id, packId, title, createdAt}", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "council-replays-"));
    try {
      const sample = buildSampleRecord("supply-chain");
      await fs.writeFile(
        path.join(tmpDir, "supply-chain-0.json"),
        JSON.stringify(sample),
        "utf8"
      );

      const summaries = await getReplaySummaries(tmpDir);
      expect(summaries).toEqual([
        {
          id: "supply-chain-0",
          packId: "supply-chain",
          title: sample.title,
          createdAt: sample.createdAt,
        },
      ]);

      const res = await getReplays();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Array.isArray(body)).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("POST /api/council/run", () => {
  let recordedFixtureDir: string | null = null;

  beforeEach(async () => {
    process.env = { ...ORIGINAL_ENV };
    liveRateLimiter.reset();
    liveConcurrencySemaphore.reset();

    // Ensure at least one recorded run exists if data/recorded-runs is empty during isolated tests
    const targetPath = path.join(
      process.cwd(),
      "data",
      "recorded-runs",
      "public-policy-0.json"
    );
    try {
      await fs.access(targetPath);
    } catch {
      recordedFixtureDir = path.dirname(targetPath);
      await fs.mkdir(recordedFixtureDir, { recursive: true });
      await fs.writeFile(
        targetPath,
        JSON.stringify(buildSampleRecord("public-policy")),
        "utf8"
      );
      process.env.__TEMP_RECORDED_FIXTURE = targetPath;
    }
  });

  afterEach(async () => {
    vi.useRealTimers();
    liveRateLimiter.reset();
    liveConcurrencySemaphore.reset();
    if (process.env.__TEMP_RECORDED_FIXTURE) {
      await fs.rm(process.env.__TEMP_RECORDED_FIXTURE, { force: true });
    }
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns 400 on malformed JSON, invalid packId, short scenarioText, or >1500 char scenarioText", async () => {
    const badJsonReq = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    expect((await postCouncilRun(badJsonReq)).status).toBe(400);

    const badPackReq = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packId: "unknown-pack",
        scenarioText: "Evaluate municipal EV bus fleet transition with ₹180Cr capex.",
        mode: "replay",
      }),
    });
    expect((await postCouncilRun(badPackReq)).status).toBe(400);

    const shortReq = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packId: "public-policy",
        scenarioText: "Too short",
        mode: "replay",
      }),
    });
    expect((await postCouncilRun(shortReq)).status).toBe(400);

    const tooLongReq = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packId: "public-policy",
        scenarioText: "x".repeat(1501),
        mode: "replay",
      }),
    });
    expect((await postCouncilRun(tooLongReq)).status).toBe(400);

    const htmlOnlyReq = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packId: "public-policy",
        scenarioText: "<div><p>hi</p></div><span>ok</span>",
        mode: "replay",
      }),
    });
    expect((await postCouncilRun(htmlOnlyReq)).status).toBe(400);
  });

  it("downgrades to replay with notice when accessCode is wrong", async () => {
    vi.useFakeTimers();
    process.env.GEMINI_API_KEY = "dummy-key";
    process.env.COUNCIL_ACCESS_CODE = "build-2036-secret";

    const req = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packId: "public-policy",
        scenarioText: getPack("public-policy").sampleScenarios[0].text,
        mode: "live",
        accessCode: "wrong-code",
      }),
    });

    const res = await postCouncilRun(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const events = await readAllSSEEvents(res);
    expect(events[0]?.type).toBe("run_started");
    if (events[0]?.type === "run_started") {
      expect(events[0].mode).toBe("replay");
    }

    const notices = events.filter((e) => e.type === "notice");
    expect(
      notices.some(
        (n) =>
          n.type === "notice" &&
          n.level === "warn" &&
          n.message.toLowerCase().includes("access code")
      )
    ).toBe(true);
    expect(
      notices.some(
        (n) =>
          n.type === "notice" &&
          n.message.includes("REPLAY of a verified live CouncilAI run")
      )
    ).toBe(true);
  });

  it("returns 429 when per-IP rate limit or global concurrency limit is exceeded", async () => {
    process.env.GEMINI_API_KEY = "dummy-key";
    process.env.LIVE_RUNS_PER_HOUR = "2";
    delete process.env.COUNCIL_ACCESS_CODE;

    const spy = vi
      .spyOn(engine, "runCouncil")
      .mockImplementation(async (input) => {
        input.onEvent?.({
          type: "run_started",
          runId: "live-test-id",
          packId: input.packId,
          scenario: input.scenario,
          mode: "live",
          ts: new Date().toISOString(),
        });
        input.onEvent?.({
          type: "run_completed",
          metrics: {
            totalLatencyMs: 10,
            llmCalls: 1,
            inputTokens: 10,
            outputTokens: 10,
            estCostUsd: 0.0001,
            fallbacks: 0,
          },
        });
        return {} as Awaited<ReturnType<typeof engine.runCouncil>>;
      });

    try {
      const makeLiveReq = (ip: string) =>
        new Request("http://localhost/api/council/run", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": ip,
          },
          body: JSON.stringify({
            packId: "public-policy",
            scenarioText: getPack("public-policy").sampleScenarios[0].text,
            mode: "live",
          }),
        });

      const res1 = await postCouncilRun(makeLiveReq("203.0.113.10"));
      expect(res1.status).toBe(200);
      await readAllSSEEvents(res1);

      const res2 = await postCouncilRun(makeLiveReq("203.0.113.10"));
      expect(res2.status).toBe(200);
      await readAllSSEEvents(res2);

      const res3 = await postCouncilRun(makeLiveReq("203.0.113.10"));
      expect(res3.status).toBe(429);
      expect(res3.headers.get("Retry-After")).toBeTruthy();

      // Concurrency cap (max 2) also returns 429
      const p1 = liveConcurrencySemaphore.tryAcquire();
      const p2 = liveConcurrencySemaphore.tryAcquire();
      expect(p1).not.toBeNull();
      expect(p2).not.toBeNull();
      const resBusy = await postCouncilRun(makeLiveReq("203.0.113.99"));
      expect(resBusy.status).toBe(429);
      p1!();
      p2!();
    } finally {
      spy.mockRestore();
    }
  });

  it("streams replay events in order with proper SSE headers and replay notice", async () => {
    vi.useFakeTimers();

    const req = new Request("http://localhost/api/council/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packId: "public-policy",
        scenarioText: getPack("public-policy").sampleScenarios[0].text,
        mode: "replay",
      }),
    });

    const res = await postCouncilRun(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "text/event-stream; charset=utf-8"
    );
    expect(res.headers.get("Cache-Control")).toBe("no-cache, no-transform");
    expect(res.headers.get("X-Accel-Buffering")).toBe("no");

    const events = await readAllSSEEvents(res);
    expect(events.length).toBeGreaterThanOrEqual(6);
    expect(events[0]?.type).toBe("run_started");
    if (events[0]?.type === "run_started") {
      expect(events[0].mode).toBe("replay");
    }
    expect(events[1]).toEqual({
      type: "notice",
      level: "info",
      message: "REPLAY of a verified live CouncilAI run",
    });

    const types = events.map((e) => e.type);
    expect(types.indexOf("plan_ready")).toBeLessThan(
      types.indexOf("critiques_ready")
    );
    expect(types.indexOf("critiques_ready")).toBeLessThan(
      types.indexOf("brief_ready")
    );
    expect(types.indexOf("brief_ready")).toBeLessThan(
      types.indexOf("audit_ready")
    );
    expect(types.at(-1)).toBe("run_completed");
  });
});
