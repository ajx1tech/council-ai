# CouncilAI

Autonomous multi-agent Decision Council built for **BUILD 2036 ("Applied AI & Agentic Intelligence")**.

## Overview
A decision-maker selects a vertical domain pack (`public-policy`, `healthcare-ops`, or `supply-chain`) and submits a high-stakes scenario. Specialized council agents plan, analyze in parallel, debate adversarially with 2036 horizon stress-testing, synthesize an auditable `DecisionBrief`, and self-audit via a cross-provider Auditor before interactive What-If weight adjustment and SHA-256 stamped approval.

## Local Development
1. Copy `.env.example` to `.env.local` and optionally populate `GEMINI_API_KEY` / `GROQ_API_KEY` (replay/mock modes work without live API keys).
2. Install dependencies: `npm install`
3. Run verification pipeline: `npm run verify`
4. Start dev server: `npm run dev`
