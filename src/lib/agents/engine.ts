import crypto from "node:crypto";
import type {
  AgentOutput,
  AuditReport,
  CallMeta,
  Critique,
  DecisionBrief,
  PackId,
  Plan,
  RunEvent,
  RunMetrics,
} from "@/lib/contracts";
import { isMock } from "@/lib/env";
import { getMock } from "@/lib/llm/mock";
import { getPack } from "@/lib/packs";
import { registerDefaultCouncilMocks } from "@/lib/agents/mocks";
import {
  runAuditor,
  runChair,
  runOrchestrator,
  runRebuttalsRound2,
  runRedTeam,
  runSpecialistsRound1,
  type StageBudget,
} from "@/lib/agents/stages";

export const MAX_COUNCIL_LLM_CALLS = 16;
export const MAX_COUNCIL_WALL_TIME_MS = 210_000;

export interface RunCouncilInput {
  scenario: string;
  packId: PackId;
  mode?: "live" | "replay" | "mock";
  onEvent?: (event: RunEvent) => void;
  signal?: AbortSignal;
  wallTimeMs?: number;
}

export interface RunCouncilResult {
  runId: string;
  packId: PackId;
  scenario: string;
  mode: "live" | "replay" | "mock";
  plan: Plan;
  round1: AgentOutput[];
  critiques: Critique[];
  round2: AgentOutput[];
  brief: DecisionBrief;
  audit: AuditReport;
  repaired: boolean;
  metrics: RunMetrics;
  events: RunEvent[];
}

function isEnvMockEnabled(): boolean {
  if (isMock()) return true;
  const mockLlm = process.env.MOCK_LLM?.trim().toLowerCase();
  return mockLlm === "1" || mockLlm === "true";
}

function createLinkedSignal(
  callerSignal: AbortSignal | undefined,
  wallMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason ?? new Error("Council run aborted"));
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      onCallerAbort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const wallTimer = setTimeout(() => {
    const err = new Error(
      `Council run exceeded ${Math.round(wallMs / 1000)}s wall-time limit`
    );
    err.name = "TimeoutError";
    controller.abort(err);
  }, wallMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(wallTimer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

function createBudget(maxCalls: number): StageBudget & { getUsed: () => number } {
  let used = 0;
  return {
    reserveCall(label: string) {
      if (used >= maxCalls) {
        throw new Error(
          `Council LLM call cap (${maxCalls}) exceeded before "${label}"`
        );
      }
      used++;
    },
    getUsed() {
      return used;
    },
  };
}

function aggregateMetrics(metas: CallMeta[], startedAt: number): RunMetrics {
  let inputTokens = 0;
  let outputTokens = 0;
  let estCostUsd = 0;
  let fallbacks = 0;

  for (const meta of metas) {
    inputTokens += meta.inputTokens;
    outputTokens += meta.outputTokens;
    estCostUsd += meta.estCostUsd;
    if (meta.fallbackFrom !== null) {
      fallbacks++;
    }
  }

  return {
    totalLatencyMs: Math.max(1, Date.now() - startedAt),
    llmCalls: metas.length,
    inputTokens,
    outputTokens,
    estCostUsd: Math.round(estCostUsd * 1_000_000) / 1_000_000,
    fallbacks,
  };
}

/**
 * Executes the full multi-agent Decision Council pipeline and streams typed RunEvents.
 */
export async function runCouncil(
  input: RunCouncilInput
): Promise<RunCouncilResult> {
  const scenario = input.scenario.trim();
  if (!scenario) {
    throw new Error("Scenario text must not be empty");
  }

  const pack = getPack(input.packId);
  const envMock = isEnvMockEnabled();
  const mode: "live" | "replay" | "mock" =
    input.mode ?? (envMock ? "mock" : "live");
  const useMock = mode === "mock" || envMock;

  if (useMock && !getMock("orchestrator")) {
    registerDefaultCouncilMocks();
  }

  const runId = crypto.randomUUID();
  const startedAt = Date.now();
  const events: RunEvent[] = [];
  const metas: CallMeta[] = [];
  const budget = createBudget(MAX_COUNCIL_LLM_CALLS);
  const { signal, cleanup } = createLinkedSignal(
    input.signal,
    input.wallTimeMs ?? MAX_COUNCIL_WALL_TIME_MS
  );

  let hasPartialOutput = false;

  const emit = (event: RunEvent) => {
    events.push(event);
    input.onEvent?.(event);
  };

  try {
    emit({
      type: "run_started",
      runId,
      packId: pack.id,
      scenario,
      mode,
      ts: new Date().toISOString(),
    });

    // Stage 1: Orchestrator
    const { plan, meta: planMeta } = await runOrchestrator({
      pack,
      scenario,
      signal,
      mock: useMock,
      budget,
    });
    metas.push(planMeta);
    hasPartialOutput = true;
    emit({ type: "plan_ready", plan, meta: planMeta });

    // Stage 2: Round 1 Parallel Specialists
    const round1Result = await runSpecialistsRound1({
      pack,
      scenario,
      plan,
      signal,
      mock: useMock,
      budget,
      onAgentStarted: (agent) => {
        emit({ type: "agent_started", agent, round: 1, tier: "fast" });
      },
      onAgentCompleted: (item) => {
        metas.push(item.meta);
        emit({
          type: "agent_completed",
          agent: item.agent,
          round: 1,
          output: item.output,
          meta: item.meta,
        });
      },
      onNotice: (notice) => {
        emit({ type: "notice", level: "warn", message: notice.message });
      },
    });

    // Stage 3: Adversarial Red Team (2036-aware)
    const { critiques, meta: redTeamMeta } = await runRedTeam({
      pack,
      scenario,
      plan,
      round1Outputs: round1Result.outputs,
      signal,
      mock: useMock,
      budget,
    });
    metas.push(redTeamMeta);
    emit({ type: "critiques_ready", critiques, meta: redTeamMeta });

    // Stage 4: Round 2 Targeted Rebuttals (max 3 parallel)
    const round2Result = await runRebuttalsRound2({
      pack,
      scenario,
      plan,
      round1Outputs: round1Result.outputs,
      critiques,
      signal,
      mock: useMock,
      budget,
      onAgentStarted: (agent) => {
        emit({ type: "agent_started", agent, round: 2, tier: "fast" });
      },
      onAgentCompleted: (item) => {
        metas.push(item.meta);
        emit({
          type: "agent_completed",
          agent: item.agent,
          round: 2,
          output: item.output,
          meta: item.meta,
        });
      },
      onNotice: (notice) => {
        emit({ type: "notice", level: "warn", message: notice.message });
      },
    });

    // Stage 5: Chair Synthesis (Revision 0)
    const chairRev0 = await runChair({
      pack,
      scenario,
      plan,
      round1Outputs: round1Result.outputs,
      critiques,
      round2Outputs: round2Result.outputs,
      signal,
      mock: useMock,
      budget,
    });
    metas.push(chairRev0.meta);
    emit({
      type: "brief_ready",
      brief: chairRev0.brief,
      meta: chairRev0.meta,
      revision: 0,
    });

    // Stage 6: Cross-Provider Auditor (Revision 0)
    const auditRev0 = await runAuditor({
      pack,
      scenario,
      plan,
      round1Outputs: round1Result.outputs,
      critiques,
      round2Outputs: round2Result.outputs,
      brief: chairRev0.brief,
      chairProvider: chairRev0.meta.provider,
      revision: 0,
      signal,
      mock: useMock,
      budget,
    });
    metas.push(auditRev0.meta);
    emit({
      type: "audit_ready",
      audit: auditRev0.audit,
      meta: auditRev0.meta,
      revision: 0,
    });

    let finalBrief = chairRev0.brief;
    let finalAudit = auditRev0.audit;
    let repaired = false;

    const needsRepair =
      !auditRev0.audit.passed ||
      auditRev0.audit.issues.some((issue) => issue.severity === "high");

    // Stage 7: Optional Single-Pass Self-Repair
    if (needsRepair) {
      repaired = true;
      const highCount = auditRev0.audit.issues.filter(
        (i) => i.severity === "high"
      ).length;
      const reason = !auditRev0.audit.passed
        ? `Audit failed (grounding=${auditRev0.audit.grounding_score}, high_issues=${highCount})`
        : `Audit flagged ${highCount} high-severity issue(s)`;

      emit({ type: "repair_started", reason });

      const chairRev1 = await runChair({
        pack,
        scenario,
        plan,
        round1Outputs: round1Result.outputs,
        critiques,
        round2Outputs: round2Result.outputs,
        auditIssues: auditRev0.audit.issues,
        previousBrief: chairRev0.brief,
        signal,
        mock: useMock,
        budget,
      });
      metas.push(chairRev1.meta);
      finalBrief = chairRev1.brief;
      emit({
        type: "brief_ready",
        brief: chairRev1.brief,
        meta: chairRev1.meta,
        revision: 1,
      });

      const auditRev1 = await runAuditor({
        pack,
        scenario,
        plan,
        round1Outputs: round1Result.outputs,
        critiques,
        round2Outputs: round2Result.outputs,
        brief: chairRev1.brief,
        chairProvider: chairRev1.meta.provider,
        revision: 1,
        signal,
        mock: useMock,
        budget,
      });
      metas.push(auditRev1.meta);
      finalAudit = auditRev1.audit;
      emit({
        type: "audit_ready",
        audit: auditRev1.audit,
        meta: auditRev1.meta,
        revision: 1,
      });
    }

    const metrics = aggregateMetrics(metas, startedAt);
    emit({ type: "run_completed", metrics });

    return {
      runId,
      packId: pack.id,
      scenario,
      mode,
      plan,
      round1: round1Result.outputs,
      critiques,
      round2: round2Result.outputs,
      brief: finalBrief,
      audit: finalAudit,
      repaired,
      metrics,
      events,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emit({
      type: "run_failed",
      message,
      partial: hasPartialOutput,
    });
    throw err;
  } finally {
    cleanup();
  }
}
