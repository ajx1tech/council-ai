import { z } from "zod";
import {
  AgentOutputSchema,
  AuditReportSchema,
  computeWeightedScore,
  CritiqueSchema,
  DecisionBriefSchema,
  PlanSchema,
  type AgentOutput,
  type AuditIssue,
  type AuditReport,
  type CallMeta,
  type Critique,
  type DecisionBrief,
  type DomainPack,
  type Plan,
  type SpecialistAgentId,
} from "@/lib/contracts";
import { callLLM } from "@/lib/llm/router";
import type { LLMProviderName } from "@/lib/llm/types";
import {
  buildAuditorPrompt,
  buildChairPrompt,
  buildOrchestratorPrompt,
  buildRedTeamPrompt,
  buildRebuttalPrompt,
  buildSpecialistPrompt,
} from "@/lib/agents/prompts";

const SPECIALIST_AGENTS: readonly SpecialistAgentId[] = [
  "analyst",
  "economist",
  "equity",
  "operator",
];

const RedTeamResponseSchema = z.object({
  critiques: z
    .array(CritiqueSchema)
    .min(3)
    .max(5)
    .refine((items) => items.some((c) => c.horizon_2036_flag), {
      message: "At least one critique must set horizon_2036_flag=true",
    }),
});

export interface StageBudget {
  reserveCall: (label: string) => void;
}

export interface StageControl {
  signal?: AbortSignal;
  mock?: boolean;
  budget?: StageBudget;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function formatErr(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function reserve(control: StageControl | undefined, label: string): void {
  control?.budget?.reserveCall(label);
}

/**
 * Stage 1: Orchestrator decomposes the scenario into a structured Plan (tier: deep).
 */
export async function runOrchestrator(
  input: { pack: DomainPack; scenario: string } & StageControl
): Promise<{ plan: Plan; meta: CallMeta }> {
  reserve(input, "orchestrator");
  const prompt = buildOrchestratorPrompt({
    pack: input.pack,
    scenario: input.scenario,
  });

  const res = await callLLM({
    tier: "deep",
    tag: "orchestrator",
    system: prompt.system,
    user: prompt.user,
    schema: PlanSchema,
    temperature: 0.2,
    signal: input.signal,
    mock: input.mock,
  });

  return { plan: res.data, meta: res.meta };
}

export interface SpecialistRunItem {
  agent: SpecialistAgentId;
  output: AgentOutput;
  meta: CallMeta;
}

export interface SpecialistFailureNotice {
  agent: SpecialistAgentId;
  message: string;
}

/**
 * Stage 2: Runs 4 specialists in parallel (tier: fast) via Promise.allSettled.
 * Proceeds if at least 3 succeed; throws if fewer than 3 succeed or run is aborted.
 */
export async function runSpecialistsRound1(
  input: {
    pack: DomainPack;
    scenario: string;
    plan: Plan;
    onAgentStarted?: (agent: SpecialistAgentId) => void;
    onAgentCompleted?: (item: SpecialistRunItem) => void;
    onNotice?: (notice: SpecialistFailureNotice) => void;
  } & StageControl
): Promise<{
  outputs: AgentOutput[];
  metas: CallMeta[];
  failures: SpecialistFailureNotice[];
}> {
  const settled = await Promise.allSettled(
    SPECIALIST_AGENTS.map(async (agent): Promise<SpecialistRunItem> => {
      reserve(input, `round1:${agent}`);
      input.onAgentStarted?.(agent);

      const prompt = buildSpecialistPrompt({
        agent,
        pack: input.pack,
        scenario: input.scenario,
        plan: input.plan,
      });

      const res = await callLLM({
        tier: "fast",
        tag: agent,
        system: prompt.system,
        user: prompt.user,
        schema: AgentOutputSchema,
        temperature: 0.3,
        signal: input.signal,
        mock: input.mock,
      });

      const normalized: AgentOutput = {
        ...res.data,
        agent,
        round: 1,
      };
      const item: SpecialistRunItem = {
        agent,
        output: normalized,
        meta: res.meta,
      };
      input.onAgentCompleted?.(item);
      return item;
    })
  );

  const outputs: AgentOutput[] = [];
  const metas: CallMeta[] = [];
  const failures: SpecialistFailureNotice[] = [];

  settled.forEach((result, index) => {
    const agent = SPECIALIST_AGENTS[index];
    if (result.status === "fulfilled") {
      outputs.push(result.value.output);
      metas.push(result.value.meta);
      return;
    }

    if (input.signal?.aborted || isAbortError(result.reason)) {
      throw result.reason instanceof Error
        ? result.reason
        : new Error("Run aborted during Round 1 specialists");
    }

    const notice: SpecialistFailureNotice = {
      agent,
      message: `Round 1 specialist "${agent}" failed: ${formatErr(result.reason)}`,
    };
    failures.push(notice);
    input.onNotice?.(notice);
  });

  if (outputs.length < 3) {
    throw new Error(
      `Round 1 failed: only ${outputs.length}/4 specialists succeeded (minimum 3 required).`
    );
  }

  return { outputs, metas, failures };
}

/**
 * Stage 3: Red Team stress-tests Round 1 outputs (tier: reason), producing 3..5 critiques
 * including at least one 2036 horizon critique.
 */
export async function runRedTeam(
  input: {
    pack: DomainPack;
    scenario: string;
    plan: Plan;
    round1Outputs: AgentOutput[];
  } & StageControl
): Promise<{ critiques: Critique[]; meta: CallMeta }> {
  reserve(input, "redteam");
  const prompt = buildRedTeamPrompt({
    pack: input.pack,
    scenario: input.scenario,
    plan: input.plan,
    round1Outputs: input.round1Outputs,
  });

  const res = await callLLM({
    tier: "reason",
    tag: "redteam",
    system: prompt.system,
    user: prompt.user,
    schema: RedTeamResponseSchema,
    temperature: 0.3,
    signal: input.signal,
    mock: input.mock,
  });

  return { critiques: res.data.critiques, meta: res.meta };
}

function selectRebuttalTargets(
  round1Outputs: AgentOutput[],
  critiques: Critique[]
): Array<{ output: AgentOutput; critiques: Critique[] }> {
  const available = new Map<SpecialistAgentId, AgentOutput>();
  for (const output of round1Outputs) {
    if (
      output.agent === "analyst" ||
      output.agent === "economist" ||
      output.agent === "equity" ||
      output.agent === "operator"
    ) {
      available.set(output.agent, output);
    }
  }

  const severityWeight: Record<Critique["severity"], number> = {
    high: 10,
    medium: 5,
    low: 1,
  };

  const scores = new Map<SpecialistAgentId, number>();
  const targetedCritiques = new Map<SpecialistAgentId, Critique[]>();

  for (const critique of critiques) {
    const target = critique.target;
    if (
      target === "analyst" ||
      target === "economist" ||
      target === "equity" ||
      target === "operator"
    ) {
      if (!available.has(target)) continue;
      const weight =
        severityWeight[critique.severity] + (critique.horizon_2036_flag ? 2 : 0);
      scores.set(target, (scores.get(target) ?? 0) + weight);
      const list = targetedCritiques.get(target) ?? [];
      list.push(critique);
      targetedCritiques.set(target, list);
    }
  }

  const ranked = [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([agent]) => ({
      output: available.get(agent)!,
      critiques: targetedCritiques.get(agent) ?? critiques,
    }));

  if (ranked.length > 0) {
    return ranked;
  }

  return [...available.values()].slice(0, 2).map((output) => ({
    output,
    critiques,
  }));
}

/**
 * Stage 4: Runs targeted Round 2 specialist rebuttals in parallel (tier: fast, max 3).
 */
export async function runRebuttalsRound2(
  input: {
    pack: DomainPack;
    scenario: string;
    plan: Plan;
    round1Outputs: AgentOutput[];
    critiques: Critique[];
    onAgentStarted?: (agent: SpecialistAgentId) => void;
    onAgentCompleted?: (item: SpecialistRunItem) => void;
    onNotice?: (notice: SpecialistFailureNotice) => void;
  } & StageControl
): Promise<{
  outputs: AgentOutput[];
  metas: CallMeta[];
  failures: SpecialistFailureNotice[];
}> {
  const targets = selectRebuttalTargets(input.round1Outputs, input.critiques);

  const settled = await Promise.allSettled(
    targets.map(async ({ output, critiques }): Promise<SpecialistRunItem> => {
      const agent = output.agent as SpecialistAgentId;
      reserve(input, `round2:${agent}`);
      input.onAgentStarted?.(agent);

      const prompt = buildRebuttalPrompt({
        agent,
        pack: input.pack,
        scenario: input.scenario,
        plan: input.plan,
        round1Output: output,
        critiques,
      });

      const res = await callLLM({
        tier: "fast",
        tag: `rebuttal:${agent}`,
        system: prompt.system,
        user: prompt.user,
        schema: AgentOutputSchema,
        temperature: 0.25,
        signal: input.signal,
        mock: input.mock,
      });

      const normalized: AgentOutput = {
        ...res.data,
        agent,
        round: 2,
      };
      const item: SpecialistRunItem = {
        agent,
        output: normalized,
        meta: res.meta,
      };
      input.onAgentCompleted?.(item);
      return item;
    })
  );

  const outputs: AgentOutput[] = [];
  const metas: CallMeta[] = [];
  const failures: SpecialistFailureNotice[] = [];

  settled.forEach((result, index) => {
    const agent = targets[index].output.agent as SpecialistAgentId;
    if (result.status === "fulfilled") {
      outputs.push(result.value.output);
      metas.push(result.value.meta);
      return;
    }

    if (input.signal?.aborted || isAbortError(result.reason)) {
      throw result.reason instanceof Error
        ? result.reason
        : new Error("Run aborted during Round 2 rebuttals");
    }

    const notice: SpecialistFailureNotice = {
      agent,
      message: `Round 2 rebuttal "${agent}" failed: ${formatErr(result.reason)}`,
    };
    failures.push(notice);
    input.onNotice?.(notice);
  });

  return { outputs, metas, failures };
}

/**
 * Recomputes deterministic weighted_score for every option and sorts descending.
 */
export function normalizeAndScoreBrief(brief: DecisionBrief): DecisionBrief {
  const scoredOptions = brief.options
    .map((option) => ({
      ...option,
      weighted_score: computeWeightedScore(option.scores),
    }))
    .sort((a, b) => b.weighted_score - a.weighted_score);

  return {
    ...brief,
    options: scoredOptions,
  };
}

/**
 * Stage 5: Chair synthesizes the DecisionBrief (tier: deep), ALWAYS recomputing
 * every option's weighted_score via computeWeightedScore and sorting options descending.
 */
export async function runChair(
  input: {
    pack: DomainPack;
    scenario: string;
    plan: Plan;
    round1Outputs: AgentOutput[];
    critiques: Critique[];
    round2Outputs: AgentOutput[];
    auditIssues?: AuditIssue[];
    previousBrief?: DecisionBrief;
  } & StageControl
): Promise<{ brief: DecisionBrief; meta: CallMeta }> {
  reserve(input, input.auditIssues ? "chair:repair" : "chair");
  const prompt = buildChairPrompt({
    pack: input.pack,
    scenario: input.scenario,
    plan: input.plan,
    round1Outputs: input.round1Outputs,
    critiques: input.critiques,
    round2Outputs: input.round2Outputs,
    auditIssues: input.auditIssues,
    previousBrief: input.previousBrief,
  });

  const res = await callLLM({
    tier: "deep",
    tag: "chair",
    system: prompt.system,
    user: prompt.user,
    schema: DecisionBriefSchema,
    temperature: 0.2,
    signal: input.signal,
    mock: input.mock,
  });

  return {
    brief: normalizeAndScoreBrief(res.data),
    meta: res.meta,
  };
}

/**
 * Stage 6: Cross-provider Auditor checks the DecisionBrief (tier: fast, preferOppositeOf chairProvider).
 */
export async function runAuditor(
  input: {
    pack: DomainPack;
    scenario: string;
    plan: Plan;
    round1Outputs: AgentOutput[];
    critiques: Critique[];
    round2Outputs: AgentOutput[];
    brief: DecisionBrief;
    chairProvider: CallMeta["provider"];
    revision: number;
  } & StageControl
): Promise<{ audit: AuditReport; meta: CallMeta }> {
  reserve(input, `auditor:rev${input.revision}`);
  const prompt = buildAuditorPrompt({
    pack: input.pack,
    scenario: input.scenario,
    plan: input.plan,
    round1Outputs: input.round1Outputs,
    critiques: input.critiques,
    round2Outputs: input.round2Outputs,
    brief: input.brief,
    revision: input.revision,
  });

  const preferOppositeOf: LLMProviderName | undefined =
    input.chairProvider === "gemini" || input.chairProvider === "groq"
      ? input.chairProvider
      : undefined;

  const res = await callLLM({
    tier: "fast",
    tag: "auditor",
    preferOppositeOf,
    system: prompt.system,
    user: prompt.user,
    schema: AuditReportSchema,
    temperature: 0.1,
    signal: input.signal,
    mock: input.mock,
  });

  return { audit: res.data, meta: res.meta };
}
