import { z } from "zod";

export const AgentIdSchema = z.enum([
  "orchestrator",
  "analyst",
  "economist",
  "equity",
  "operator",
  "redteam",
  "auditor",
  "chair",
]);
export type AgentId = z.infer<typeof AgentIdSchema>;

export const SpecialistAgentIdSchema = z.enum([
  "analyst",
  "economist",
  "equity",
  "operator",
]);
export type SpecialistAgentId = z.infer<typeof SpecialistAgentIdSchema>;

export const ModelTierSchema = z.enum(["fast", "reason", "deep"]);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const ProviderSchema = z.enum(["gemini", "groq", "mock"]);
export type Provider = z.infer<typeof ProviderSchema>;

export const PackIdSchema = z.enum([
  "public-policy",
  "healthcare-ops",
  "supply-chain",
]);
export type PackId = z.infer<typeof PackIdSchema>;

export const WeightsSchema = z.object({
  impact: z.number().min(0),
  feasibility: z.number().min(0),
  cost: z.number().min(0),
  risk: z.number().min(0),
  equity: z.number().min(0),
});
export type Weights = z.infer<typeof WeightsSchema>;

export const DEFAULT_WEIGHTS: Weights = {
  impact: 0.3,
  feasibility: 0.25,
  cost: 0.15,
  risk: 0.15,
  equity: 0.15,
};

export const ClaimSchema = z.object({
  claim: z.string().min(1),
  support: z.enum(["evidence", "assumption", "inference"]),
  confidence: z.number().min(0).max(1),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const AgentNumberSchema = z.object({
  label: z.string().min(1),
  value: z.number().finite(),
  unit: z.string().min(1),
  basis: z.string().min(1),
});
export type AgentNumber = z.infer<typeof AgentNumberSchema>;

export const AgentOutputSchema = z.object({
  agent: AgentIdSchema,
  round: z.union([z.literal(1), z.literal(2)]),
  stance: z.string().min(1).max(300),
  claims: z.array(ClaimSchema).min(2).max(7),
  numbers: z.array(AgentNumberSchema),
  recommendations: z.array(z.string().min(1)),
  concerns: z.array(z.string().min(1)),
});
export type AgentOutput = z.infer<typeof AgentOutputSchema>;

export const PlanOptionSchema = z.object({
  name: z.string().min(1),
  summary: z.string().min(1),
});
export type PlanOption = z.infer<typeof PlanOptionSchema>;

export const PlanSchema = z.object({
  decision_statement: z.string().min(1),
  sub_questions: z.array(z.string().min(1)).min(3).max(6),
  success_criteria: z.array(z.string().min(1)).min(3).max(5),
  options_to_evaluate: z.array(PlanOptionSchema).min(2).max(4),
  agent_focus: z.object({
    analyst: z.string().min(1),
    economist: z.string().min(1),
    equity: z.string().min(1),
    operator: z.string().min(1),
  }),
});
export type Plan = z.infer<typeof PlanSchema>;

export const CritiqueSchema = z.object({
  target: AgentIdSchema,
  issue: z.string().min(1),
  severity: z.enum(["low", "medium", "high"]),
  horizon_2036_flag: z.boolean(),
  suggested_test: z.string().min(1),
});
export type Critique = z.infer<typeof CritiqueSchema>;

export const OptionScoresSchema = z.object({
  impact: z.number().int().min(1).max(5),
  feasibility: z.number().int().min(1).max(5),
  cost: z.number().int().min(1).max(5),
  risk: z.number().int().min(1).max(5),
  equity: z.number().int().min(1).max(5),
});
export type OptionScores = z.infer<typeof OptionScoresSchema>;

export const DecisionOptionSchema = z.object({
  name: z.string().min(1),
  summary: z.string().min(1),
  scores: OptionScoresSchema,
  weighted_score: z.number().finite(),
});
export type DecisionOption = z.infer<typeof DecisionOptionSchema>;

export const KeyRiskSchema = z.object({
  risk: z.string().min(1),
  likelihood: z.number().int().min(1).max(5),
  severity: z.number().int().min(1).max(5),
  mitigation: z.string().min(1),
  owner: z.string().min(1),
});
export type KeyRisk = z.infer<typeof KeyRiskSchema>;

export const DissentItemSchema = z.object({
  agent: AgentIdSchema,
  objection: z.string().min(1),
  resolved: z.boolean(),
});
export type DissentItem = z.infer<typeof DissentItemSchema>;

export const BriefAssumptionSchema = z.object({
  text: z.string().min(1),
  kind: z.enum(["evidence", "assumption"]),
});
export type BriefAssumption = z.infer<typeof BriefAssumptionSchema>;

export const DecisionBriefSchema = z.object({
  headline: z.string().min(1),
  recommendation: z.object({
    choice: z.string().min(1),
    rationale: z.string().min(1),
  }),
  options: z.array(DecisionOptionSchema).min(1),
  confidence: z.object({
    score: z.number().int().min(0).max(100),
    drivers: z.array(z.string().min(1)),
    would_change_if: z.array(z.string().min(1)),
  }),
  key_risks: z.array(KeyRiskSchema),
  action_plan: z.object({
    d30: z.array(z.string().min(1)),
    d60: z.array(z.string().min(1)),
    d90: z.array(z.string().min(1)),
  }),
  dissent: z.array(DissentItemSchema),
  assumptions: z.array(BriefAssumptionSchema),
  kpis_to_track: z.array(z.string().min(1)),
});
export type DecisionBrief = z.infer<typeof DecisionBriefSchema>;

export const AuditIssueSchema = z.object({
  severity: z.enum(["low", "medium", "high"]),
  location: z.string().min(1),
  issue: z.string().min(1),
  fix: z.string().min(1),
});
export type AuditIssue = z.infer<typeof AuditIssueSchema>;

export const AuditReportSchema = z.object({
  passed: z.boolean(),
  grounding_score: z.number().int().min(0).max(100),
  issues: z.array(AuditIssueSchema),
});
export type AuditReport = z.infer<typeof AuditReportSchema>;

export const CallMetaSchema = z.object({
  provider: ProviderSchema,
  model: z.string().min(1),
  latencyMs: z.number().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  attempts: z.number().int().positive(),
  fallbackFrom: z.string().nullable(),
  estCostUsd: z.number().nonnegative(),
});
export type CallMeta = z.infer<typeof CallMetaSchema>;

export const RunMetricsSchema = z.object({
  totalLatencyMs: z.number().nonnegative(),
  llmCalls: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estCostUsd: z.number().nonnegative(),
  fallbacks: z.number().int().nonnegative(),
});
export type RunMetrics = z.infer<typeof RunMetricsSchema>;

export const RunEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("run_started"),
    runId: z.string().min(1),
    packId: PackIdSchema,
    scenario: z.string().min(1),
    mode: z.enum(["live", "replay", "mock"]),
    ts: z.string().min(1),
  }),
  z.object({
    type: z.literal("plan_ready"),
    plan: PlanSchema,
    meta: CallMetaSchema,
  }),
  z.object({
    type: z.literal("agent_started"),
    agent: AgentIdSchema,
    round: z.union([z.literal(1), z.literal(2)]),
    tier: ModelTierSchema,
  }),
  z.object({
    type: z.literal("agent_completed"),
    agent: AgentIdSchema,
    round: z.union([z.literal(1), z.literal(2)]),
    output: AgentOutputSchema,
    meta: CallMetaSchema,
  }),
  z.object({
    type: z.literal("critiques_ready"),
    critiques: z.array(CritiqueSchema),
    meta: CallMetaSchema,
  }),
  z.object({
    type: z.literal("brief_ready"),
    brief: DecisionBriefSchema,
    meta: CallMetaSchema,
    revision: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("audit_ready"),
    audit: AuditReportSchema,
    meta: CallMetaSchema,
    revision: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("repair_started"),
    reason: z.string().min(1),
  }),
  z.object({
    type: z.literal("notice"),
    level: z.enum(["info", "warn"]),
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal("run_completed"),
    metrics: RunMetricsSchema,
  }),
  z.object({
    type: z.literal("run_failed"),
    message: z.string().min(1),
    partial: z.boolean(),
  }),
]);
export type RunEvent = z.infer<typeof RunEventSchema>;

export const RunRecordSchema = z.object({
  runId: z.string().min(1),
  packId: PackIdSchema,
  title: z.string().min(1),
  scenario: z.string().min(1),
  events: z.array(RunEventSchema),
  createdAt: z.string().min(1),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

export const SampleScenarioSchema = z.object({
  title: z.string().min(1),
  text: z.string().min(1),
});
export type SampleScenario = z.infer<typeof SampleScenarioSchema>;

export const DomainPackSchema = z.object({
  id: PackIdSchema,
  name: z.string().min(1),
  tagline: z.string().min(1),
  icon: z.string().min(1),
  horizon2036Constraint: z.string().min(1),
  agentFocus: z.object({
    analyst: z.string().min(1),
    economist: z.string().min(1),
    equity: z.string().min(1),
    operator: z.string().min(1),
    redteam: z.string().min(1),
  }),
  kpis: z.array(z.string().min(1)).length(5),
  hardConstraints: z.array(z.string().min(1)).length(3),
  riskTaxonomy: z.array(z.string().min(1)).length(6),
  sampleScenarios: z.array(SampleScenarioSchema).length(3),
});
export type DomainPack = z.infer<typeof DomainPackSchema>;

/**
 * Computes a normalized weighted score on a 1..5 scale where higher is always better.
 * Cost and risk scores (1 = lowest/best, 5 = highest/worst) are inverted via (6 - score).
 */
export function computeWeightedScore(
  scores: OptionScores,
  weights: Weights = DEFAULT_WEIGHTS
): number {
  const totalWeight =
    weights.impact +
    weights.feasibility +
    weights.cost +
    weights.risk +
    weights.equity;

  if (totalWeight <= 0) {
    return 0;
  }

  const raw =
    scores.impact * weights.impact +
    scores.feasibility * weights.feasibility +
    (6 - scores.cost) * weights.cost +
    (6 - scores.risk) * weights.risk +
    scores.equity * weights.equity;

  return Math.round((raw / totalWeight) * 10000) / 10000;
}
