import type { DomainPack } from "@/lib/contracts";

export const publicPolicyPack: DomainPack = {
  id: "public-policy",
  name: "Public Policy & Civic Governance",
  tagline: "Tier-2 Indian municipal council capital allocation and resilience planning",
  icon: "Landmark",
  horizon2036Constraint:
    "All civic investments must remain viable under 2036 peak urban heatwaves (>47°C wet-bulb stress), EV charging grid saturation during evening peaks, and 35% projected urban population growth.",
  agentFocus: {
    analyst:
      "Quantify ward-level demand, capital payback periods, grid load profiles, and measurable service delivery baselines.",
    economist:
      "Evaluate ₹Cr fiscal sustainability, municipal bond capacity, O&M cost recovery, and subsidy leakage risks.",
    equity:
      "Protect informal settlements, daily-wage commuters, and low-income wards from displacement or regressive tariff shocks.",
    operator:
      "Assess tender timelines, PWD/DISCOM inter-agency dependencies, contractor capacity, and monsoon/summer execution windows.",
    redteam:
      "Stress-test against 2036 heatwave peaks, EV grid overload, 35% population surge, and political/judicial implementation bottlenecks.",
  },
  kpis: [
    "Per-capita essential service coverage (%)",
    "Fiscal O&M cost recovery ratio",
    "Ward-level climate resilience index",
    "Citizen commute or access latency (minutes)",
    "Capital execution variance vs. baseline (%)",
  ],
  hardConstraints: [
    "Zero unbudgeted municipal debt exceeding state fiscal responsibility caps",
    "No disproportionate service cutoffs for notified slum and EWS households",
    "Full compliance with statutory environmental and municipal procurement norms",
  ],
  riskTaxonomy: [
    "Peak-summer grid brownout and transformer thermal derating",
    "Contractor delay and tender litigation slippage",
    "Regressive tariff backlash from low-income wards",
    "Monsoon drainage overflow and asset damage",
    "State grant disbursement delay causing cashflow freeze",
    "2036 urban sprawl outpacing trunk infrastructure capacity",
  ],
  sampleScenarios: [
    {
      title: "EV Bus Fleet Transition on ₹180Cr Capex",
      text: "Our Tier-2 municipal transport corporation holds a ₹180Cr green-mobility grant that lapses in 18 months. Depot chargers currently serve 20 electric buses, while 140 diesel buses reach retirement by 2028. DISCOM warns that fast-charging 100 e-buses between 18:00 and 22:00 will overload two feeder substations unless battery-swapping or off-peak solar microgrids are built. Council must decide between an upfront 90-bus purchase with depot upgrades, a phased gross-cost contract with private operators, or hybrid CNG-EV bridging while protecting ₹10–₹20 student and daily-wage fares.",
    },
    {
      title: "Monsoon Flood-Ward Relocation vs Sponge-City Drainage",
      text: "Three low-lying riverfront wards housing 42,000 residents experienced severe waterlogging in four of the last five monsoons, disrupting schools and primary clinics for weeks. State disaster funds offer ₹240Cr, but require choosing within 60 days between phased relocation of 3,200 vulnerable households to peri-urban transit housing or in-situ sponge-city retention parks, box culverts, and smart pumping stations. Relocation risks livelihood loss and commuter distance penalties, while in-situ drainage faces land-encroachment litigation and uncertain performance under 2036 cloudburst intensity.",
    },
    {
      title: "Tiered Water-Tariff Reform & 24x7 Metering",
      text: "Non-revenue water losses stand at 38% across the city, and the water utility runs an annual ₹64Cr operating deficit financed by delaying capital maintenance. Peripheral wards rely on erratic tanker supply while central commercial zones enjoy flat-rate unmetered connections. The commissioner proposes universal smart metering and a steep telescopic tariff above 15 kiloliters per household per month. Elected ward councilors fear middle-class backlash ahead of municipal polls, while summer reservoir depletion threatens rationing unless demand is curbed and leakages are plugged within 24 months.",
    },
  ],
};
