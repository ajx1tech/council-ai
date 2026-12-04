import type {
  AgentOutput,
  AuditReport,
  Critique,
  DecisionBrief,
  Plan,
} from "@/lib/contracts";
import { registerMock } from "@/lib/llm/mock";

const MOCK_PLAN: Plan = {
  decision_statement:
    "Select the optimal fleet transition and depot energy architecture to utilize the ₹180Cr green-mobility grant within 18 months while retiring 140 diesel buses by 2028, avoiding DISCOM substation overload, and protecting ₹10–₹20 student and daily-wage fares through 2036.",
  sub_questions: [
    "How can 100+ electric buses charge without overloading the two feeder substations during 18:00–22:00 peaks?",
    "Which procurement structure utilizes the ₹180Cr grant before the 18-month expiry while preserving municipal O&M solvency?",
    "How do we guarantee ₹10–₹20 fares for daily-wage and student commuters through 2036?",
    "What thermal derating and battery-buffering specs are needed for >47°C wet-bulb heatwaves and 35% urban growth by 2036?",
  ],
  success_criteria: [
    "Full utilization of ₹180Cr grant prior to 18-month deadline without breaching debt caps",
    "Zero feeder substation trips during 18:00–22:00 evening dispatch window",
    "Preserved ₹10–₹20 base fare tier for EWS, student, and daily-wage commuters",
    "Sustained fleet availability >=92% under >47°C 2036 peak heatwave conditions",
  ],
  options_to_evaluate: [
    {
      name: "Phased GCC + Solar-Buffered Depot Microgrids",
      summary:
        "Deploy 90–100 e-buses via Gross-Cost Contract (GCC) in two tranches, using ₹180Cr grant for depot battery-buffered solar microgrids, 50°C-rated transformers, and off-peak staggered charging.",
    },
    {
      name: "Upfront 90-Bus Capex Purchase + Feeder Upgrade",
      summary:
        "Purchase 90 e-buses outright with the ₹180Cr grant and fund emergency DISCOM substation upgrades separately from municipal reserves.",
    },
    {
      name: "Hybrid CNG-EV Bridge Fleet",
      summary:
        "Procure 45 e-buses with depot chargers and 95 CNG buses as a bridge, splitting fleet maintenance across dual fuel ecosystems.",
    },
  ],
  agent_focus: {
    analyst:
      "Model feeder load curves for 18:00–22:00 charging, diesel retirement schedule (140 buses by 2028), and ward demand growth to 2036.",
    economist:
      "Compare ₹180Cr grant absorption, GCC per-km viability gap, O&M cost recovery, and subsidy sustainability.",
    equity:
      "Safeguard ₹10–₹20 student/daily-wage fares and peripheral ward service frequency without regressive surcharges.",
    operator:
      "Assess 18-month tender execution, DISCOM inter-agency timeline, battery-buffer EPC, and 2036 heatwave cooling specs.",
  },
};

const MOCK_ROUND1: Record<"analyst" | "economist" | "equity" | "operator", AgentOutput> = {
  analyst: {
    agent: "analyst",
    round: 1,
    stance:
      "Peak 18:00–22:00 depot load for 100 fast-charged e-buses trips feeder limits; solar-battery buffering plus staggered off-peak charging cuts peak draw by ~55%.",
    claims: [
      {
        claim: "20 e-buses operate today while 140 diesel buses retire by 2028, leaving an 18-month grant window.",
        support: "evidence",
        confidence: 0.96,
      },
      {
        claim: "Concentrated 18:00–22:00 fast charging of 100 e-buses exceeds current two-substation feeder headroom.",
        support: "evidence",
        confidence: 0.92,
      },
      {
        claim: "A 35% urban population surge by 2036 raises baseline corridor ridership and off-peak turnaround pressure.",
        support: "inference",
        confidence: 0.84,
      },
      {
        claim: "Co-located 4 MWh BESS per main depot shaves evening feeder peak below overload thresholds.",
        support: "assumption",
        confidence: 0.72,
      },
    ],
    numbers: [
      { label: "Green-Mobility Grant", value: 180, unit: "INR Cr", basis: "scenario input" },
      { label: "Diesel Buses Retiring", value: 140, unit: "buses", basis: "scenario input (by 2028)" },
      { label: "Existing E-Buses", value: 20, unit: "buses", basis: "scenario input" },
      { label: "Grant Expiry Window", value: 18, unit: "months", basis: "scenario input" },
    ],
    recommendations: [
      "Pair depot upgrades with stationary BESS and automated smart-charging queues outside 18:00–22:00.",
      "Benchmark ward-level route headways for 2036 +35% ridership growth before locking bus lengths.",
    ],
    concerns: [
      "Upfront 90-bus purchase without BESS risks stranded fleet availability during evening peaks.",
    ],
  },
  economist: {
    agent: "economist",
    round: 1,
    stance:
      "Phased GCC leverages ₹180Cr grant for depot microgrids and viability-gap escrow rather than sinking 100% of capital into depreciating bus chassis.",
    claims: [
      {
        claim: "₹180Cr upfront capex is insufficient to both buy 90 e-buses outright and reinforce two substations.",
        support: "inference",
        confidence: 0.86,
      },
      {
        claim: "GCC shifts battery replacement and mid-life thermal degradation risk onto private fleet operators.",
        support: "inference",
        confidence: 0.82,
      },
      {
        claim: "Ring-fencing ₹30Cr as a fare-stability escrow keeps ₹10–₹20 fares viable if state grants slip.",
        support: "assumption",
        confidence: 0.7,
      },
    ],
    numbers: [
      { label: "Total Grant Cap", value: 180, unit: "INR Cr", basis: "scenario input" },
      { label: "Protected Fare Band Max", value: 20, unit: "INR", basis: "scenario input (₹10–₹20)" },
      { label: "Suggested Fare Escrow", value: 30, unit: "INR Cr", basis: "assumption: 12-month O&M buffer" },
    ],
    recommendations: [
      "Deploy ₹180Cr across depot microgrids, feeder upgrades, and milestone-linked GCC mobilization.",
      "Avoid splitting maintenance budgets across parallel CNG and EV workshops beyond 2028.",
    ],
    concerns: [
      "State grant disbursement delays could trigger GCC operator payment arrears and service cuts.",
    ],
  },
  equity: {
    agent: "equity",
    round: 1,
    stance:
      "Preserving ₹10–₹20 fares and peripheral ward route coverage requires binding fare-cap covenants; hybrid CNG shifts emission burdens onto low-income corridors.",
    claims: [
      {
        claim: "Student and daily-wage commuters rely on ₹10–₹20 fare slabs for essential mobility.",
        support: "evidence",
        confidence: 0.94,
      },
      {
        claim: "Unfunded O&M deficits historically drive tariff hikes or service cuts on low-margin peripheral wards.",
        support: "inference",
        confidence: 0.85,
      },
      {
        claim: "Air-conditioned e-buses with shaded solar-powered bus bays mitigate 2036 >47°C wet-bulb commuter heat stress.",
        support: "inference",
        confidence: 0.8,
      },
    ],
    numbers: [
      { label: "Student & Wage Fare Floor", value: 10, unit: "INR", basis: "scenario input" },
      { label: "Student & Wage Fare Ceiling", value: 20, unit: "INR", basis: "scenario input" },
    ],
    recommendations: [
      "Codify ₹10–₹20 fare protection and minimum peripheral-ward headways inside the GCC concession contract.",
      "Prioritize zero-emission corridors in high-density low-income wards first.",
    ],
    concerns: [
      "If private GCC operator faces cashflow strain, low-ridership EWS routes risk silent curtailment.",
    ],
  },
  operator: {
    agent: "operator",
    round: 1,
    stance:
      "18-month grant expiry favors modular depot BESS + phased GCC tenders over slow DISCOM substation builds, provided 2036 heatwave specs are locked upfront.",
    claims: [
      {
        claim: "Fast-charging 100 e-buses between 18:00 and 22:00 threatens immediate overload on two feeder substations.",
        support: "evidence",
        confidence: 0.95,
      },
      {
        claim: "DISCOM civil substation expansion routinely slips past 18 months due to right-of-way and tender litigation.",
        support: "inference",
        confidence: 0.81,
      },
      {
        claim: "Standard depot chargers derate sharply above 45°C ambient unless liquid-cooled and 50°C-rated.",
        support: "assumption",
        confidence: 0.76,
      },
    ],
    numbers: [
      { label: "Peak Charging Window", value: 4, unit: "hours", basis: "scenario input (18:00-22:00)" },
      { label: "Target E-Bus Load", value: 100, unit: "buses", basis: "scenario input" },
      { label: "2036 Ambient Design Spec", value: 50, unit: "deg C", basis: "assumption: >47°C wet-bulb margin" },
    ],
    recommendations: [
      "Issue turnkey EPC for depot solar-battery microgrids within 30 days to lock grant commitment.",
      "Mandate 50°C thermal derating immunity and flooded-monsoon IP67 battery enclosures.",
    ],
    concerns: [
      "Tender litigation or contractor slippage could cause the 18-month grant to lapse.",
    ],
  },
};

const MOCK_CRITIQUES: { critiques: Critique[] } = {
  critiques: [
    {
      target: "operator",
      issue:
        "Depot microgrid spec lacks explicit thermal derating and monsoon drainage elevation checks for 2036 >47°C heatwaves and urban sprawl peak loads.",
      severity: "high",
      horizon_2036_flag: true,
      suggested_test:
        "Simulate 50°C ambient charger throughput and 35% higher 2036 fleet dwell energy draw.",
    },
    {
      target: "economist",
      issue:
        "GCC cashflow assumes steady state viability-gap payouts without testing a 6-to-9 month state grant disbursement freeze.",
      severity: "high",
      horizon_2036_flag: false,
      suggested_test:
        "Stress-test operator liquidity under a 9-month grant lag with escrow covenant triggers.",
    },
    {
      target: "equity",
      issue:
        "Fare protection relies on contractual caps without enforceable penalty mechanisms if peripheral-ward frequency drops.",
      severity: "medium",
      horizon_2036_flag: false,
      suggested_test:
        "Tie 20% of monthly GCC per-km payout to GPS-verified peripheral-ward headway compliance.",
    },
    {
      target: "analyst",
      issue:
        "Evening peak load estimate does not separate 2028 140-bus diesel replacement from 2036 35% population-driven fleet expansion.",
      severity: "medium",
      horizon_2036_flag: true,
      suggested_test:
        "Model feeder headroom at both 2028 (160 fleet) and 2036 (+35% demand) horizons.",
    },
  ],
};

const MOCK_ROUND2: Record<"analyst" | "economist" | "equity" | "operator", AgentOutput> = {
  operator: {
    agent: "operator",
    round: 2,
    stance:
      "Concede 2036 thermal gap: revise depot EPC spec to mandate 50°C-rated dry transformers, liquid-cooled chargers, and monsoon-elevated BESS plinths.",
    claims: [
      {
        claim: "Elevating BESS enclosures and specifying 50°C-rated transformers directly counters 2036 heatwave and monsoon risks.",
        support: "inference",
        confidence: 0.87,
      },
      {
        claim: "Modular container BESS can be commissioned within 9 months, beating 18-month grant expiry.",
        support: "assumption",
        confidence: 0.78,
      },
    ],
    numbers: [
      { label: "Thermal Spec Margin", value: 50, unit: "deg C", basis: "assumption: 2036 >47°C wet-bulb buffer" },
      { label: "BESS Commissioning Lead", value: 9, unit: "months", basis: "assumption: modular EPC" },
    ],
    recommendations: [
      "Require 50°C continuous-duty certification and IP67 elevated plinths in Phase-1 EPC tender.",
    ],
    concerns: [
      "Substation transformer import lead times require immediate DISCOM slot reservation in D30.",
    ],
  },
  economist: {
    agent: "economist",
    round: 2,
    stance:
      "Tighten fiscal model: establish an irrevocable ₹30Cr escrow and step-in liquidity line to survive up to 9 months of state grant delay.",
    claims: [
      {
        claim: "A ring-fenced ₹30Cr municipal escrow protects GCC disbursements during 9-month state grant delays.",
        support: "inference",
        confidence: 0.84,
      },
      {
        claim: "All-in phased GCC + microgrid keeps municipal debt strictly below state fiscal caps.",
        support: "assumption",
        confidence: 0.76,
      },
    ],
    numbers: [
      { label: "Grant-Delay Buffer", value: 9, unit: "months", basis: "assumption: Red Team stress test" },
      { label: "Escrow Reserve", value: 30, unit: "INR Cr", basis: "assumption: municipal ring-fence" },
    ],
    recommendations: [
      "Mandate an escrow replenishment covenant and 60-day invoice SLA in the GCC agreement.",
    ],
    concerns: [
      "Municipal treasury must pre-commit escrow before RFP award to avoid bidder risk premiums.",
    ],
  },
  equity: {
    agent: "equity",
    round: 2,
    stance:
      "Agree penalty gap: link 20% of GCC monthly payments to GPS-audited peripheral-ward headway SLAs and locked ₹10–₹20 fare slabs.",
    claims: [
      {
        claim: "Linking 20% of GCC payout to GPS headway SLAs prevents silent route cuts in EWS wards.",
        support: "inference",
        confidence: 0.88,
      },
      {
        claim: "Preserving ₹10–₹20 fares prevents regressive transport shock for daily-wage households.",
        support: "evidence",
        confidence: 0.94,
      },
    ],
    numbers: [
      { label: "SLA-Linked Payout Share", value: 20, unit: "%", basis: "assumption: Red Team mitigation" },
    ],
    recommendations: [
      "Embed automated GTFS/GPS headway penalties and fare-cap clauses in the final concession.",
    ],
    concerns: [
      "Manual fare-waiver verification could leak subsidies unless digitized via smart cards.",
    ],
  },
  analyst: {
    agent: "analyst",
    round: 2,
    stance:
      "Split load forecast into 2028 (160-bus retirement target) and 2036 (+35% expansion), confirming modular BESS scales linearly with depot solar.",
    claims: [
      {
        claim: "140 retiring diesel buses plus 20 existing e-buses establish a 160-bus 2028 baseline.",
        support: "evidence",
        confidence: 0.95,
      },
      {
        claim: "Adding +35% 2036 capacity requires reserving feeder expansion conduits during Phase-1 depot civil works.",
        support: "inference",
        confidence: 0.85,
      },
    ],
    numbers: [
      { label: "2028 Baseline Fleet", value: 160, unit: "buses", basis: "scenario input (20 e-bus + 140 diesel)" },
      { label: "2036 Growth Factor", value: 35, unit: "%", basis: "horizon2036Constraint" },
    ],
    recommendations: [
      "Oversize depot cable trenches and switchgear bays now for 2036 +35% fleet expansion.",
    ],
    concerns: [
      "Daytime solar yield may dip during prolonged monsoon cloud cover without grid backup.",
    ],
  },
};

const MOCK_BRIEF_REV0: DecisionBrief = {
  headline: "Phase EV Fleet Transition via GCC + Solar-Buffered Depot Microgrids",
  recommendation: {
    choice: "Phased GCC + Solar-Buffered Depot Microgrids",
    rationale:
      "Absorbs the ₹180Cr grant within the 18-month deadline without overloading evening DISCOM feeders, protects ₹10–₹20 fares, and shifts battery-aging risk onto private GCC operators.",
  },
  options: [
    {
      name: "Hybrid CNG-EV Bridge Fleet",
      summary:
        "Split capital across 45 e-buses and 95 CNG buses while maintaining dual fuel workshops.",
      scores: { impact: 3, feasibility: 4, cost: 3, risk: 3, equity: 3 },
      weighted_score: 9.99, // Intentionally inaccurate to test deterministic override
    },
    {
      name: "Phased GCC + Solar-Buffered Depot Microgrids",
      summary:
        "Deploy 90–100 e-buses in two GCC tranches paired with depot solar-battery microgrids and off-peak staggered charging.",
      scores: { impact: 5, feasibility: 4, cost: 2, risk: 2, equity: 5 },
      weighted_score: 1.11, // Intentionally inaccurate to test deterministic override
    },
    {
      name: "Upfront 90-Bus Capex Purchase + Feeder Upgrade",
      summary:
        "Buy 90 e-buses outright immediately and fund DISCOM substation reinforcement from city reserves.",
      scores: { impact: 4, feasibility: 2, cost: 4, risk: 5, equity: 3 },
      weighted_score: 4.5, // Intentionally inaccurate to test deterministic override
    },
  ],
  confidence: {
    score: 79,
    drivers: [
      "Strong convergence across analyst, economist, and operator on avoiding 18:00–22:00 feeder overload",
      "18-month grant deadline satisfied via immediate depot EPC commitment",
    ],
    would_change_if: [
      "DISCOM commits to completing full substation upgrade within 12 months at zero municipal cost",
      "Battery stationary storage prices spike >30% before EPC award",
    ],
  },
  key_risks: [
    {
      risk: "Contractor delay and tender litigation slippage causing 18-month grant lapse",
      likelihood: 3,
      severity: 4,
      mitigation: "Pre-qualify standard state-rate EPC vendors within 30 days",
      owner: "Municipal Commissioner",
    },
  ],
  action_plan: {
    d30: [
      "Commit ₹180Cr grant milestones via depot solar-BESS EPC RFP and DISCOM feeder slot lock",
    ],
    d60: [
      "Publish Phased GCC bus tender incorporating ₹10–₹20 fare protection and 20% GPS headway SLA",
    ],
    d90: [
      "Award Phase-1 microgrid civil works with 2036 expansion conduits",
    ],
  },
  dissent: [
    {
      agent: "redteam",
      objection: "Grant disbursement freeze and 2036 >47°C thermal derating remain under-specified.",
      resolved: false,
    },
  ],
  assumptions: [
    { text: "₹180Cr green-mobility grant lapses in 18 months", kind: "evidence" },
    { text: "20 e-buses operate today and 140 diesel buses retire by 2028", kind: "evidence" },
    { text: "Depot BESS shaves evening peak charging load", kind: "assumption" },
  ],
  kpis_to_track: [
    "Per-capita essential service coverage (%)",
    "Fiscal O&M cost recovery ratio",
    "Ward-level climate resilience index",
  ],
};

const MOCK_BRIEF_REV1: DecisionBrief = {
  ...MOCK_BRIEF_REV0,
  headline:
    "Phase EV Fleet via GCC + 50°C-Rated Solar-Buffered Microgrids & Escrow Shield",
  confidence: {
    score: 86,
    drivers: [
      "2036 >47°C heatwave thermal derating mitigated via 50°C-rated transformers and elevated monsoon plinths",
      "State grant delay risk hedged by ₹30Cr ring-fenced municipal escrow covenant",
      "Peripheral-ward equity enforced via 20% GPS headway-linked GCC payout",
    ],
    would_change_if: [
      "DISCOM completes full substation reinforcement within 12 months at zero municipal capex",
      "Municipal council fails to fund the ₹30Cr escrow prior to GCC RFP award",
    ],
  },
  key_risks: [
    {
      risk: "Peak-summer grid brownout and transformer thermal derating (>47°C 2036 wet-bulb)",
      likelihood: 4,
      severity: 4,
      mitigation: "Mandate 50°C-rated dry transformers, liquid-cooled chargers, and 4 MWh BESS peak-shaving",
      owner: "Chief Depot Electrical Engineer",
    },
    {
      risk: "State grant disbursement delay causing cashflow freeze for GCC operator",
      likelihood: 3,
      severity: 4,
      mitigation: "Ring-fence ₹30Cr municipal escrow covering 9 months of viability-gap payments",
      owner: "Municipal Finance Officer",
    },
    {
      risk: "Regressive tariff backlash or route cuts in low-income wards",
      likelihood: 3,
      severity: 4,
      mitigation: "Lock ₹10–₹20 fare ceiling and tie 20% of GCC payout to GPS-verified peripheral headways",
      owner: "Transit Equity & SLA Directorate",
    },
    {
      risk: "Monsoon drainage overflow and asset damage plus tender litigation slippage",
      likelihood: 3,
      severity: 3,
      mitigation: "Specify IP67 elevated BESS plinths and pre-approved state rate-contract EPC milestones",
      owner: "Municipal Commissioner",
    },
    {
      risk: "2036 urban sprawl (+35% growth) outpacing trunk depot infrastructure",
      likelihood: 4,
      severity: 3,
      mitigation: "Pre-lay oversized feeder conduits and modular solar-bay expansion pads in Phase 1",
      owner: "Urban Mobility Planner",
    },
  ],
  action_plan: {
    d30: [
      "Lock ₹30Cr municipal escrow resolution and issue Phase-1 50°C-rated solar-BESS EPC tender",
      "Execute DISCOM joint protocol reserving off-peak charging allocation",
    ],
    d60: [
      "Float Phased GCC tender with binding ₹10–₹20 fare cap, 20% GPS headway SLA, and IP67 specs",
    ],
    d90: [
      "Award depot microgrid EPC with 2036 +35% conduit oversizing and begin Phase-1 civil works",
    ],
  },
  dissent: [
    {
      agent: "redteam",
      objection: "2036 >47°C thermal derating and 9-month grant freeze risk.",
      resolved: true,
    },
    {
      agent: "equity",
      objection: "Silent curtailment risk on peripheral EWS routes.",
      resolved: true,
    },
  ],
  assumptions: [
    { text: "₹180Cr green-mobility grant lapses in 18 months", kind: "evidence" },
    { text: "20 e-buses operate today and 140 diesel buses retire by 2028", kind: "evidence" },
    { text: "Student and daily-wage commuters require ₹10–₹20 fare protection", kind: "evidence" },
    { text: "4 MWh modular BESS per main depot commissions within 9 months", kind: "assumption" },
    { text: "₹30Cr escrow absorbs up to 9 months of state grant lag", kind: "assumption" },
  ],
  kpis_to_track: [
    "Per-capita essential service coverage (%)",
    "Fiscal O&M cost recovery ratio",
    "Ward-level climate resilience index",
    "Citizen commute or access latency (minutes)",
    "Capital execution variance vs. baseline (%)",
  ],
};

const MOCK_AUDIT_REV0: AuditReport = {
  passed: false,
  grounding_score: 72,
  issues: [
    {
      severity: "high",
      location: "key_risks",
      issue:
        "Brief omits explicit 2036 >47°C transformer thermal derating mitigation, monsoon IP67 flood protection, and state grant delay escrow from pack riskTaxonomy.",
      fix: "Add concrete mitigations for 50°C thermal derating, ₹30Cr grant-delay escrow, IP67 monsoon plinths, and 2036 +35% conduit expansion.",
    },
    {
      severity: "medium",
      location: "dissent[0]",
      issue: "Red Team dissent on grant freeze and thermal derating remains marked unresolved.",
      fix: "Resolve dissent through explicit escrow and 50°C EPC specifications.",
    },
  ],
};

const MOCK_AUDIT_REV1: AuditReport = {
  passed: true,
  grounding_score: 94,
  issues: [
    {
      severity: "low",
      location: "assumptions[3]",
      issue: "Monitor 9-month BESS commissioning schedule weekly against 18-month grant cutoff.",
      fix: "Include bi-weekly EPC milestone audit in D60 review.",
    },
  ],
};

/**
 * Registers deterministic, schema-valid mock responses for all council agent tags.
 * Auditor returns a failing high-severity report on revision 0 and passes on revision 1
 * so tests and mock CLI runs verify the single-pass self-repair loop end-to-end.
 */
export function registerDefaultCouncilMocks(): void {
  registerMock("orchestrator", () => structuredClone(MOCK_PLAN));
  registerMock("analyst", () => structuredClone(MOCK_ROUND1.analyst));
  registerMock("economist", () => structuredClone(MOCK_ROUND1.economist));
  registerMock("equity", () => structuredClone(MOCK_ROUND1.equity));
  registerMock("operator", () => structuredClone(MOCK_ROUND1.operator));
  registerMock("redteam", () => structuredClone(MOCK_CRITIQUES));
  registerMock("rebuttal:analyst", () => structuredClone(MOCK_ROUND2.analyst));
  registerMock("rebuttal:economist", () => structuredClone(MOCK_ROUND2.economist));
  registerMock("rebuttal:equity", () => structuredClone(MOCK_ROUND2.equity));
  registerMock("rebuttal:operator", () => structuredClone(MOCK_ROUND2.operator));
  registerMock("chair", (req) => {
    const isRepair = req.user.includes("[AUDIT REPAIR PASS]");
    return structuredClone(isRepair ? MOCK_BRIEF_REV1 : MOCK_BRIEF_REV0);
  });
  registerMock("auditor", (req) => {
    const isRev1 = req.user.includes("Audit Revision: 1");
    return structuredClone(isRev1 ? MOCK_AUDIT_REV1 : MOCK_AUDIT_REV0);
  });
}
