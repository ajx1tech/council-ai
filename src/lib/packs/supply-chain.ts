import type { DomainPack } from "@/lib/contracts";

export const supplyChainPack: DomainPack = {
  id: "supply-chain",
  name: "Precision Supply Chain & Manufacturing",
  tagline: "Mid-size industrial resilience, localization compliance, and margin protection",
  icon: "Factory",
  horizon2036Constraint:
    "Sourcing and factory decisions must remain compliant and margin-positive under 2036 carbon-border adjustment tariffs (CBAM), domestic semiconductor localization mandates, and automated 99.5% factory-floor SLAs.",
  agentFocus: {
    analyst:
      "Quantify lead-time distributions, safety-stock buffers, line-stoppage penalties, and BOM cost deltas across supplier tiers.",
    economist:
      "Model gross margin erosion, working-capital lockup, tariff exposure, and dual-sourcing tooling payback periods.",
    equity:
      "Assess factory-floor workforce safety, MSME supplier payment liquidity, and regional employment impact of reshoring shifts.",
    operator:
      "Evaluate PPAP/automotive qualification timelines, SMT line changeover downtime, customs clearance, and ERP inventory sync.",
    redteam:
      "Stress-test against 2036 carbon-border penalties, semiconductor origin audits, single-point Tier-2 chokepoints, and automated SLA breaches.",
  },
  kpis: [
    "On-Time In-Full (OTIF) customer delivery (%)",
    "Gross contribution margin (%)",
    "Days of Inventory on Hand (DOH)",
    "Scope 3 embedded carbon intensity (kg CO2e/unit)",
    "Unplanned assembly line downtime (hours/month)",
  ],
  hardConstraints: [
    "Avoid OEM line-stoppage penalty triggers exceeding ₹50L per week",
    "Meet export customer RoHS, conflict-mineral, and carbon-disclosure audit rules",
    "Keep net working-capital cash conversion cycle below 75 days",
  ],
  riskTaxonomy: [
    "Single-source Tier-1/Tier-2 facility outage or force majeure",
    "Maritime chokepoint rerouting adding 18–25 transit days",
    "Export carbon-border tariff surcharge eroding European margins",
    "Domestic semiconductor and magnet origin-rule non-compliance",
    "Emergency air-freight spot rate spike wiping out unit margin",
    "Automated assembly cell starvation from quality-hold batches",
  ],
  sampleScenarios: [
    {
      title: "Tier-1 PCB Supplier Fire Disruption",
      text: "A fire at our sole Tier-1 6-layer automotive PCB vendor in Pune has halted deliveries for an estimated 8 to 10 weeks, leaving us with 19 days of finished board inventory. Two European and domestic EV powertrain OEMs enforce ₹45L daily line-stop penalties if shipments slip beyond week three. Engineering can qualify an alternate domestic fabricator in 5 weeks at a 14% unit cost premium, expedite air-freighted bare boards from a Taiwanese partner lacking Indian localization certification, or negotiate partial redesign using 4-layer stock.",
    },
    {
      title: "Red Sea Port Delay vs Air-Freight Margin Split",
      text: "Maritime rerouting around the Cape of Good Hope has stretched incoming precision servo-actuator transit times from 24 to 46 days, threatening Q3 SLA commitments for three automated packaging clients. Air-freighting the full 12-ton backlog costs ₹3.8Cr, erasing 9 percentage points of quarterly EBITDA margin. Operations must weigh air-freighting only top-tier penalty-bearing SKUs, absorbing a one-time 12-day delivery reset with contractual rebates, or accelerating local CNC sub-assembly at 80% capacity while hedging ocean container slots.",
    },
    {
      title: "Dual-Sourcing EV Motor Magnets",
      text: "Export customers representing 44% of revenue now require verified non-single-country rare-earth provenance and audited Scope 3 emissions by 2028 ahead of stricter 2036 carbon-border tariffs. Our current sintered NdFeB magnet supplier delivers lowest landed cost but relies on a single overseas refinery facing export quota volatility. Leadership must decide whether to co-invest ₹22Cr in a domestic heavy-rare-earth-free ferrite-assisted motor redesign, commit to a 3-year take-or-pay contract with a higher-cost Japanese/Australian joint venture, or build a 120-day strategic stockpile.",
    },
  ],
};
