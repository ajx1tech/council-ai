import { NextResponse } from "next/server";
import { z } from "zod";
import { runCouncil } from "@/lib/agents/engine";
import { PackIdSchema, type RunEvent, type RunRecord } from "@/lib/contracts";
import { getAccessCode, hasGemini, hasGroq } from "@/lib/env";
import { findRecordedRun } from "@/lib/replays";
import {
  constantTimeEqual,
  getClientIp,
  liveConcurrencySemaphore,
  liveRateLimiter,
  MAX_SCENARIO_LENGTH,
  MIN_SCENARIO_LENGTH,
  sanitizeScenario,
} from "@/lib/security";

export const runtime = "nodejs";
export const maxDuration = 300;

const CouncilRunRequestSchema = z.object({
  packId: PackIdSchema,
  scenarioText: z
    .string()
    .trim()
    .min(MIN_SCENARIO_LENGTH)
    .max(MAX_SCENARIO_LENGTH),
  mode: z.enum(["live", "replay"]),
  accessCode: z.string().optional(),
  replayId: z.string().trim().min(1).optional(),
});

const REPLAY_NOTICE_MESSAGE = "REPLAY of a verified live CouncilAI run";
const HEARTBEAT_INTERVAL_MS = 15_000;

function computeReplayDelayMs(event: RunEvent): number {
  const weights: Record<RunEvent["type"], number> = {
    run_started: 220,
    notice: 260,
    agent_started: 350,
    repair_started: 450,
    plan_ready: 800,
    agent_completed: 620,
    critiques_ready: 850,
    brief_ready: 900,
    audit_ready: 880,
    run_completed: 350,
    run_failed: 350,
  };
  const delay = weights[event.type] ?? 500;
  return Math.min(900, Math.max(220, delay));
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new Error("Aborted"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    };

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function buildReplayEvents(
  record: RunRecord,
  downgradeNotice: string | null
): { initial: RunEvent[]; paced: RunEvent[] } {
  const firstStart = record.events.find((e) => e.type === "run_started");
  const runStarted: RunEvent = firstStart
    ? { ...firstStart, mode: "replay" }
    : {
        type: "run_started",
        runId: record.runId,
        packId: record.packId,
        scenario: record.scenario,
        mode: "replay",
        ts: record.createdAt,
      };

  const initial: RunEvent[] = [
    runStarted,
    {
      type: "notice",
      level: "info",
      message: REPLAY_NOTICE_MESSAGE,
    },
  ];

  if (downgradeNotice) {
    initial.push({
      type: "notice",
      level: "warn",
      message: downgradeNotice,
    });
  }

  const paced = record.events.filter((event) => {
    if (event.type === "run_started") return false;
    if (event.type === "notice" && event.message === REPLAY_NOTICE_MESSAGE) {
      return false;
    }
    return true;
  });

  return { initial, paced };
}

export async function POST(request: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400 }
    );
  }

  const parsed = CouncilRunRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid request payload",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const sanitizedScenario = sanitizeScenario(parsed.data.scenarioText);
  if (sanitizedScenario.length < MIN_SCENARIO_LENGTH) {
    return NextResponse.json(
      {
        error: `Scenario text must be at least ${MIN_SCENARIO_LENGTH} characters after sanitization`,
      },
      { status: 400 }
    );
  }

  let effectiveMode: "live" | "replay" = parsed.data.mode;
  let downgradeNotice: string | null = null;

  if (effectiveMode === "live") {
    const hasKeys = hasGemini() || hasGroq();
    const requiredCode = getAccessCode();
    const accessAuthorized =
      !requiredCode ||
      (typeof parsed.data.accessCode === "string" &&
        parsed.data.accessCode.length > 0 &&
        constantTimeEqual(parsed.data.accessCode, requiredCode));

    if (!hasKeys) {
      effectiveMode = "replay";
      downgradeNotice =
        "No live LLM API keys configured on server; downgraded to verified replay mode.";
    } else if (!accessAuthorized) {
      effectiveMode = "replay";
      downgradeNotice =
        "Invalid or missing access code for live mode; downgraded to verified replay mode.";
    }
  }

  let releaseLivePermit: (() => void) | null = null;

  if (effectiveMode === "live") {
    releaseLivePermit = liveConcurrencySemaphore.tryAcquire();
    if (!releaseLivePermit) {
      return NextResponse.json(
        {
          error:
            "Concurrency limit exceeded: maximum 2 concurrent live council runs are allowed. Please retry shortly or use replay mode.",
        },
        { status: 429 }
      );
    }

    const clientIp = getClientIp(request);
    const rate = liveRateLimiter.check(clientIp);
    if (!rate.allowed) {
      releaseLivePermit();
      releaseLivePermit = null;
      return NextResponse.json(
        {
          error: "Hourly rate limit exceeded for live council runs.",
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rate.retryAfterSeconds),
          },
        }
      );
    }
  }

  let replayRecord: RunRecord | null = null;
  if (effectiveMode === "replay") {
    const found = await findRecordedRun({
      packId: parsed.data.packId,
      replayId: parsed.data.replayId,
    });
    if (!found) {
      return NextResponse.json(
        {
          error: "No verified replay recording found for the requested pack.",
        },
        { status: 404 }
      );
    }
    replayRecord = found.record;
  }

  const encoder = new TextEncoder();
  const abortController = new AbortController();

  const onRequestAbort = () => {
    abortController.abort(request.signal.reason ?? new Error("Client disconnected"));
  };

  if (request.signal.aborted) {
    onRequestAbort();
  } else {
    request.signal.addEventListener("abort", onRequestAbort, { once: true });
  }

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let streamClosed = false;

  const cleanup = () => {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    request.signal.removeEventListener("abort", onRequestAbort);
    if (releaseLivePermit) {
      releaseLivePermit();
      releaseLivePermit = null;
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueueRaw = (text: string) => {
        if (streamClosed || abortController.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          streamClosed = true;
        }
      };

      const sendEvent = (event: RunEvent) => {
        enqueueRaw(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      };

      const closeStream = () => {
        if (streamClosed) return;
        streamClosed = true;
        try {
          controller.close();
        } catch {
          // Ignore double-close errors
        }
      };

      heartbeatTimer = setInterval(() => {
        enqueueRaw(": ping\n\n");
      }, HEARTBEAT_INTERVAL_MS);

      try {
        if (effectiveMode === "live") {
          let sawTerminalEvent = false;
          try {
            await runCouncil({
              packId: parsed.data.packId,
              scenario: sanitizedScenario,
              mode: "live",
              signal: abortController.signal,
              onEvent: (event) => {
                if (
                  event.type === "run_completed" ||
                  event.type === "run_failed"
                ) {
                  sawTerminalEvent = true;
                }
                sendEvent(event);
              },
            });
          } catch (err) {
            if (!sawTerminalEvent && !abortController.signal.aborted) {
              const message =
                err instanceof Error ? err.message : "Live council run failed";
              sendEvent({
                type: "run_failed",
                message,
                partial: false,
              });
            }
          }
        } else if (replayRecord) {
          const { initial, paced } = buildReplayEvents(
            replayRecord,
            downgradeNotice
          );
          for (const event of initial) {
            if (abortController.signal.aborted) break;
            sendEvent(event);
          }

          for (const event of paced) {
            if (abortController.signal.aborted) break;
            await abortableSleep(
              computeReplayDelayMs(event),
              abortController.signal
            );
            if (abortController.signal.aborted) break;
            sendEvent(event);
          }
        }
      } catch {
        // Abort errors terminate the stream gracefully
      } finally {
        cleanup();
        closeStream();
      }
    },
    cancel() {
      streamClosed = true;
      abortController.abort(new Error("Stream cancelled by client"));
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
