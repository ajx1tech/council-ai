import { describe, expect, it } from "vitest";
import {
  computeWeightedScore,
  DecisionBriefSchema,
  DomainPackSchema,
  type DecisionBrief,
} from "@/lib/contracts";
import {
  getAccessCode,
  getChain,
  getRateLimitPerHour,
  hasGemini,
  hasGroq,
  isMock,
} from "@/lib/env";
import { getPack, PACK_LIST, PACKS } from "@/lib/packs";

const VALID_BRIEF: DecisionBrief = {
  headline: "Phase EV depot upgrades with off-peak solar microgrids",
  recommendation: {
    choice: "Phased Gross-Cost Contract with Solar Buffer",
    rationale:
      "Avoids 18:00-22:00 substation overload while protecting ₹10-₹20 fares and keeping capex within ₹180Cr.",
  },
  options: [
    {
      name: "Phased Gross-Cost Contract with Solar Buffer",
      summary: "Deploy 60 buses in Phase 1 with battery-buffered depot microgrids.",
      scores: { impact: 5, feasibility: 4, cost: 2, risk: 2, equity: 5 },
      weighted_score: 4.15,
    },
    {
      name: "Upfront 90-Bus Purchase",
      summary: "Buy 90 buses immediately without feeder reinforcement.",
      scores: { impact: 4, feasibility: 2, cost: 4, risk: 5, equity: 3 },
      weighted_score: 2.6,
    },
  ],
  confidence: {
    score: 82,
    drivers: ["DISCOM feeder load study", "Grant 18-month expiry constraint"],
    would_change_if: ["Solar storage capex rises >25%"],
  },
  key_risks: [
    {
      risk: "Transformer thermal derating during 2036 >47°C heatwaves",
      likelihood: 4,
      severity: 4,
      mitigation: "Specify 50°C-rated dry-type transformers and liquid-cooled chargers",
      owner: "Municipal Transport Engineer",
    },
  ],
  action_plan: {
    d30: ["Publish phased GCC RFP and lock feeder upgrade slot with DISCOM"],
    d60: ["Award Phase 1 depot solar-battery EPC contract"],
    d90: ["Commission first 30 off-peak smart-charging bays"],
  },
  dissent: [
    {
      agent: "redteam",
      objection: "Private GCC operator may default if farebox subsidies lag.",
      resolved: true,
    },
  ],
  assumptions: [
    {
      text: "State green-mobility grant remains valid for 18 months",
      kind: "evidence",
    },
    {
      text: "Battery cell prices decline 8% over 24 months",
      kind: "assumption",
    },
  ],
  kpis_to_track: [
    "Per-capita essential service coverage (%)",
    "Fiscal O&M cost recovery ratio",
  ],
};

describe("DecisionBriefSchema", () => {
  it("validates a well-formed DecisionBrief", () => {
    const result = DecisionBriefSchema.safeParse(VALID_BRIEF);
    expect(result.success).toBe(true);
  });

  it("rejects a malformed DecisionBrief", () => {
    const badSample = {
      ...VALID_BRIEF,
      confidence: {
        score: 140, // out of 0..100 range
        drivers: [],
        would_change_if: [],
      },
      options: [
        {
          name: "Invalid Option",
          summary: "Out-of-bounds score",
          scores: { impact: 6, feasibility: 4, cost: 2, risk: 2, equity: 5 },
          weighted_score: 4.0,
        },
      ],
    };

    const result = DecisionBriefSchema.safeParse(badSample);
    expect(result.success).toBe(false);
  });
});

describe("computeWeightedScore", () => {
  it("computes exact weighted score with default weights and inverted cost/risk", () => {
    // 5*0.30 + 4*0.25 + (6-2)*0.15 + (6-2)*0.15 + 5*0.15
    // = 1.50 + 1.00 + 0.60 + 0.60 + 0.75 = 4.45
    const score = computeWeightedScore({
      impact: 5,
      feasibility: 4,
      cost: 2,
      risk: 2,
      equity: 5,
    });
    expect(score).toBe(4.45);
  });

  it("handles custom normalized and unnormalized slider weights", () => {
    const normalized = computeWeightedScore(
      { impact: 4, feasibility: 3, cost: 1, risk: 5, equity: 2 },
      { impact: 0.4, feasibility: 0.2, cost: 0.2, risk: 0.1, equity: 0.1 }
    );
    // 4*0.4 + 3*0.2 + (6-1)*0.2 + (6-5)*0.1 + 2*0.1 = 1.6 + 0.6 + 1.0 + 0.1 + 0.2 = 3.5
    expect(normalized).toBe(3.5);

    const sliderPercentages = computeWeightedScore(
      { impact: 4, feasibility: 3, cost: 1, risk: 5, equity: 2 },
      { impact: 40, feasibility: 20, cost: 20, risk: 10, equity: 10 }
    );
    expect(sliderPercentages).toBe(3.5);

    const zeroWeights = computeWeightedScore(
      { impact: 4, feasibility: 3, cost: 1, risk: 5, equity: 2 },
      { impact: 0, feasibility: 0, cost: 0, risk: 0, equity: 0 }
    );
    expect(zeroWeights).toBe(0);
  });
});

describe("Domain Packs", () => {
  it("contains all 3 expected packs with 5 KPIs, 3 hard constraints, 6 risk taxonomy items, 1 horizon2036Constraint, and 3 sample scenarios", () => {
    expect(Object.keys(PACKS).sort()).toEqual([
      "healthcare-ops",
      "public-policy",
      "supply-chain",
    ]);
    expect(PACK_LIST).toHaveLength(3);

    for (const pack of PACK_LIST) {
      const parsed = DomainPackSchema.safeParse(pack);
      expect(parsed.success).toBe(true);
      expect(getPack(pack.id)).toBe(pack);

      expect(pack.kpis).toHaveLength(5);
      expect(pack.hardConstraints).toHaveLength(3);
      expect(pack.riskTaxonomy).toHaveLength(6);
      expect(pack.horizon2036Constraint.trim().length).toBeGreaterThan(20);
      expect(pack.sampleScenarios).toHaveLength(3);

      for (const scenario of pack.sampleScenarios) {
        const wordCount = scenario.text.trim().split(/\s+/).length;
        expect(wordCount).toBeGreaterThanOrEqual(60);
        expect(wordCount).toBeLessThanOrEqual(110);
      }
    }
  });
});

describe("Server env parser", () => {
  it("works with zero env vars and returns clean defaults", () => {
    const prevEnv = { ...process.env };
    try {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GROQ_API_KEY;
      delete process.env.COUNCIL_MOCK;
      delete process.env.COUNCIL_ACCESS_CODE;
      delete process.env.COUNCIL_RATE_LIMIT_PER_HOUR;
      delete process.env.GEMINI_CHAIN_FAST;

      expect(hasGemini()).toBe(false);
      expect(hasGroq()).toBe(false);
      expect(isMock()).toBe(false);
      expect(getAccessCode()).toBeUndefined();
      expect(getRateLimitPerHour()).toBe(20);
      expect(getChain("GEMINI_CHAIN_FAST")).toEqual([
        "gemini-2.5-flash-lite",
        "gemini-2.5-flash",
      ]);

      process.env.GEMINI_CHAIN_FAST = " model-a , model-b , ";
      expect(getChain("GEMINI_CHAIN_FAST")).toEqual(["model-a", "model-b"]);
    } finally {
      process.env = prevEnv;
    }
  });
});
