import fs from "node:fs";
import path from "node:path";
import { runCouncil } from "@/lib/agents/engine";
import {
  PackIdSchema,
  RunRecordSchema,
  type PackId,
  type RunRecord,
} from "@/lib/contracts";
import { hasGemini, hasGroq, isMock } from "@/lib/env";
import { getPack, PACK_LIST } from "@/lib/packs";
import { RECORDED_RUNS_DIR } from "@/lib/replays";

function loadDotEnvIfNeeded(): void {
  const root = process.cwd();
  for (const filename of [".env", ".env.local"]) {
    const filePath = path.join(root, filename);
    if (!fs.existsSync(filePath)) continue;

    const content = fs.readFileSync(filePath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
      const eqIdx = normalized.indexOf("=");
      if (eqIdx <= 0) continue;

      const key = normalized.slice(0, eqIdx).trim();
      let value = normalized.slice(eqIdx + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      } else {
        const hashIdx = value.indexOf(" #");
        if (hashIdx !== -1) {
          value = value.slice(0, hashIdx).trim();
        }
      }

      if (!(key in process.env) && value.length > 0) {
        process.env[key] = value;
      }
    }
  }
}

function assertLiveEnvironment(): void {
  const mockLlm = process.env.MOCK_LLM?.trim().toLowerCase();
  if (mockLlm === "1" || mockLlm === "true" || isMock()) {
    throw new Error(
      "record-run refuses to run in mock mode (MOCK_LLM=1 / COUNCIL_MOCK=true). Real live LLM credentials are required."
    );
  }

  if (!hasGemini() && !hasGroq()) {
    throw new Error(
      "Cannot record live run: neither GEMINI_API_KEY nor GROQ_API_KEY is configured."
    );
  }
}

interface RecordTarget {
  packId: PackId;
  scenarioIndex: number;
}

interface ParsedArgs {
  targets: RecordTarget[];
  runAll: boolean;
  force: boolean;
}

const INTER_PACK_WAIT_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseArgs(argv: string[]): ParsedArgs {
  let runAll = false;
  let force = false;
  let packRaw: string | undefined;
  let scenarioRaw = "0";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--mock") {
      throw new Error("record-run refuses --mock: only live runs may be recorded.");
    }
    if (arg === "--all") {
      runAll = true;
      continue;
    }
    if (arg === "--force") {
      force = true;
      continue;
    }
    if (arg === "--pack" && i + 1 < argv.length) {
      packRaw = argv[++i];
      continue;
    }
    if (arg === "--scenario" && i + 1 < argv.length) {
      scenarioRaw = argv[++i];
      continue;
    }
  }

  if (!/^\d+$/.test(scenarioRaw)) {
    throw new Error(`Invalid --scenario "${scenarioRaw}": must be a non-negative integer.`);
  }
  const scenarioIndex = Number.parseInt(scenarioRaw, 10);

  if (runAll) {
    return {
      targets: PACK_LIST.map((pack) => ({
        packId: pack.id,
        scenarioIndex,
      })),
      runAll,
      force,
    };
  }

  if (!packRaw) {
    throw new Error(
      "Specify --all or --pack <public-policy|healthcare-ops|supply-chain> [--scenario 0]"
    );
  }

  const parsedPack = PackIdSchema.safeParse(packRaw);
  if (!parsedPack.success) {
    throw new Error(
      `Invalid --pack "${packRaw}". Expected one of: public-policy, healthcare-ops, supply-chain`
    );
  }

  return {
    targets: [{ packId: parsedPack.data, scenarioIndex }],
    runAll,
    force,
  };
}

async function recordSingleTarget(target: RecordTarget): Promise<void> {
  const pack = getPack(target.packId);
  const sample = pack.sampleScenarios[target.scenarioIndex];
  if (!sample) {
    throw new Error(
      `Scenario index ${target.scenarioIndex} out of range for pack "${pack.id}" (0..${pack.sampleScenarios.length - 1})`
    );
  }

  console.log(
    `\n▶ Recording LIVE run for pack="${pack.id}" scenario=${target.scenarioIndex} ("${sample.title}")...`
  );

  const result = await runCouncil({
    packId: pack.id,
    scenario: sample.text,
    mode: "live",
    wallTimeMs: 420_000,
    onEvent: (event) => {
      if (event.type === "plan_ready") {
        console.log(`  • plan_ready (${event.meta.provider}/${event.meta.model}, ${event.meta.latencyMs}ms)`);
      } else if (event.type === "agent_completed") {
        console.log(`  • ${event.agent} R${event.round} (${event.meta.provider}/${event.meta.model}, ${event.meta.latencyMs}ms)`);
      } else if (event.type === "critiques_ready") {
        console.log(`  • critiques_ready (${event.meta.provider}/${event.meta.model}, ${event.meta.latencyMs}ms)`);
      } else if (event.type === "brief_ready") {
        console.log(`  • brief_ready rev=${event.revision} (${event.meta.provider}/${event.meta.model}, ${event.meta.latencyMs}ms)`);
      } else if (event.type === "audit_ready") {
        console.log(`  • audit_ready rev=${event.revision} passed=${event.audit.passed} (${event.meta.provider}/${event.meta.model}, ${event.meta.latencyMs}ms)`);
      } else if (event.type === "repair_started") {
        console.log(`  • repair_started: ${event.reason}`);
      } else if (event.type === "notice") {
        console.log(`  ! [${event.level}] ${event.message}`);
      }
    },
  });

  if (result.mode !== "live") {
    throw new Error(`Expected live run mode, got "${result.mode}"`);
  }

  const record: RunRecord = RunRecordSchema.parse({
    runId: result.runId,
    packId: pack.id,
    title: sample.title,
    scenario: result.scenario,
    events: result.events,
    createdAt: new Date().toISOString(),
  });

  fs.mkdirSync(RECORDED_RUNS_DIR, { recursive: true });
  const outPath = path.join(
    RECORDED_RUNS_DIR,
    `${pack.id}-${target.scenarioIndex}.json`
  );
  fs.writeFileSync(outPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");

  console.log(
    `✓ Saved ${path.relative(process.cwd(), outPath)} | latency=${result.metrics.totalLatencyMs}ms | calls=${result.metrics.llmCalls} | estCostUsd=$${result.metrics.estCostUsd.toFixed(6)}`
  );
}

async function main(): Promise<void> {
  loadDotEnvIfNeeded();
  assertLiveEnvironment();

  const { targets, runAll, force } = parseArgs(process.argv.slice(2));
  const pendingTargets = targets.filter((target) => {
    if (runAll && !force) {
      const outPath = path.join(
        RECORDED_RUNS_DIR,
        `${target.packId}-${target.scenarioIndex}.json`
      );
      if (fs.existsSync(outPath)) {
        console.log(
          `↷ Skipping ${path.relative(process.cwd(), outPath)} (already exists; pass --force to overwrite)`
        );
        return false;
      }
    }
    return true;
  });

  for (let i = 0; i < pendingTargets.length; i++) {
    if (i > 0) {
      console.log(`\n⏳ Waiting ${INTER_PACK_WAIT_MS / 1000}s between packs to let Groq TPM reset...`);
      await sleep(INTER_PACK_WAIT_MS);
    }
    await recordSingleTarget(pendingTargets[i]);
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`record-run error: ${msg}`);
  process.exit(1);
});
