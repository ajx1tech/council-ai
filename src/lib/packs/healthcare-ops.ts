import type { DomainPack } from "@/lib/contracts";

export const healthcareOpsPack: DomainPack = {
  id: "healthcare-ops",
  name: "Healthcare Operations Command",
  tagline: "District hospital surge readiness, staffing resilience, and clinical continuity",
  icon: "HeartPulse",
  horizon2036Constraint:
    "Clinical operating models must withstand 2036 chronic-disease multimorbidity loads, climate-driven vector-borne outbreak spikes, and structural nursing workforce shortages of 20–25%.",
  agentFocus: {
    analyst:
      "Model bed occupancy trajectories, patient throughput bottlenecks, ALOS reductions, and diagnostic turnaround times.",
    economist:
      "Analyze cost per QALY/bed-day, overtime burn rate, consumables inventory working capital, and insurer/PMJAY reimbursement gaps.",
    equity:
      "Ensure rural referral access, maternal/elderly triage fairness, and zero algorithmic bias against uninsured or low-literacy patients.",
    operator:
      "Evaluate shift rosters, biomedical maintenance SLAs, oxygen/cold-chain redundancy, and clinician cognitive load during surges.",
    redteam:
      "Stress-test against 2036 chronic-disease compounding, climate vector outbreaks, 22%+ nursing attrition, and cascading clinical errors.",
  },
  kpis: [
    "Door-to-triage median wait time (minutes)",
    "ICU & step-down bed occupancy rate (%)",
    "Preventable 30-day readmission rate (%)",
    "Nurse-to-patient safe ratio compliance (%)",
    "Critical stockout incidents per quarter (count)",
  ],
  hardConstraints: [
    "Zero compromise on emergency life-saving triage for indigent or uninsured patients",
    "Maintain minimum safe ICU nurse-to-patient ratios under statutory clinical norms",
    "Strict compliance with cold-chain integrity and patient data privacy regulations",
  ],
  riskTaxonomy: [
    "Vector-borne outbreak surge saturating general and step-down wards",
    "Nursing burnout and unscheduled shift attrition cascade",
    "Biomedical alert fatigue causing delayed deterioration escalation",
    "Cold-chain excursion spoiling biologics and vaccines",
    "Oxygen manifold or backup generator failure during heatwave grid dip",
    "Rural PHC referral delays creating late-stage critical admissions",
  ],
  sampleScenarios: [
    {
      title: "Pre-Festival Dengue Surge Bed Reallocation",
      text: "With monsoon stagnation peaking three weeks before major regional festivals, district surveillance projects a 2.8x jump in febrile thrombocytopenia admissions over the next 21 days. Our 450-bed district hospital currently runs at 88% baseline occupancy across medicine and elective surgery, with only 14 spare step-down beds. Medical superintendents must decide whether to postpone 60% of elective orthopedic procedures, convert two outpatient wings into hydration day-care units, or contract 40 overflow beds from private nursing homes despite uncertain platelet availability and PMJAY rate caps.",
    },
    {
      title: "ICU Triage Automation Under 22% Nurse Shortfall",
      text: "Persistent attrition and delayed state recruitment have left our 48-bed ICU and HDU operating with a 22% registered-nurse shortfall, forcing mandatory overtime and raising near-miss medication incidents. A health-tech vendor proposes deploying continuous vitals telemetry with automated early-warning triage scoring and AI shift-handover summaries within 90 days. Clinical leads are split between funding the automation pilot out of capital reserves, hiring higher-cost locum agency nurses for six months, or capping tertiary trauma referrals while upskilling general-ward nurses on standardized escalation protocols.",
    },
    {
      title: "Essential-Medicine Cold-Chain Disruption",
      text: "Two regional vaccine and insulin depots failed compressor audits after consecutive 45°C afternoons, putting ₹4.2Cr of temperature-sensitive biologics, oxytocin, and snake-venom antivenom at risk ahead of rural outreach drives. Replacing centralized chillers takes 14 weeks due to import lead times. Hospital command must choose between leasing solar-hybrid mobile cold rooms for hub clinics, shifting to decentralized twice-weekly courier replenishment with passive phase-change boxes, or pre-positioning emergency buffers at block PHCs with higher spoilage risk.",
    },
  ],
};
