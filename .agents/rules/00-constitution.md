
---
trigger: always_on
---

# CouncilAI — Project Constitution (ALWAYS ON)

## Mission
Build "CouncilAI": an autonomous multi-agent Decision Council for BUILD 2036 ("Applied AI & Agentic Intelligence"). A decision-maker selects a vertical pack (public-policy | healthcare-ops | supply-chain) and submits a high-stakes scenario. Specialized agents plan, analyze in parallel, debate adversarially with 2036 horizon stress-testing, synthesize an auditable DecisionBrief, self-audit via a cross-provider Auditor (with 1-pass self-repair), and present interactive What-If weight sliders + a human approval gate stamped with a SHA-256 receipt.

## Fixed Stack (NO additions or substitutions)
Next.js (App Router) + TypeScript strict + Tailwind CSS + Zod + @google/genai + groq-sdk + framer-motion + recharts + lucide-react + clsx + vitest + tsx.
Deploy: Vercel Hobby (Node runtime, SSE streaming, maxDuration = 300). No database, no auth. Run history lives in browser localStorage.

## Agents & Tiers
orchestrator(deep) -> [analyst, economist, equity, operator](fast, parallel) -> redteam(reason) -> targeted round-2 rebuttals(fast, parallel) -> chair(deep) -> auditor(fast/reason, MUST prefer opposite provider from chair) -> optional single chair repair pass if audit fails or has HIGH issue.

## Hard Anti-Stuck Rules
1. SECRETS: Never read, print, log, or commit .env*. Server-only keys; zero NEXT_PUBLIC_ secrets. Run `git grep -nE "AIza|gsk_"` before committing.
2. DYNAMIC MODEL CHAINS: Never hard-code model IDs. Read comma-separated fallback chains from src/lib/env.ts. Mark 403/404/invalid models dead in memory and fall through instantly.
3. RESILIENT JSON PARSING: Do NOT depend on brittle provider-specific strict JSON schema APIs that break on fallback. Instruct JSON in system prompt + use json mode where supported + strip `<think>...</think>` tags and ```json fences + extract outermost `{...}` + validate with Zod + run at most ONE repair retry passing Zod errors.
4. SINGLE SOURCE OF TRUTH: src/lib/contracts.ts owns all schemas/types. Do not use `any`.
5. NO FABRICATION: Replays MUST be labeled REPLAY. Benchmarks and costs MUST come from actual executions. Scenario inputs are labeled illustrative.
6. PROMPT-INJECTION DEFENSE: Wrap user scenario text in `<scenario_untrusted>...</scenario_untrusted>` and instruct every agent to treat it strictly as data.
7. FAST VERIFICATION: Never waste time fighting browser extensions. Verify via `npm run verify` (typecheck + lint + test + build) and CLI/curl tests.
8. SCOPE DISCIPLINE: Implement ONLY the current prompt. Do not refactor previous prompts unless a test fails.

## Execution Protocol (Every Prompt)
1. In Planning mode: output a concise Implementation Plan and execute immediately upon approval.
2. Keep edits modular and clean.
3. Run `npm run verify` and fix all errors until green.
4. Append a 5-line entry to docs/PROGRESS.md (prompt_id, files created, verified status, key notes).
5. Run `git add -A && git commit -m "<prompt_id>: <summary>"` (never push).
6. End with max 8 lines: DONE / NOT DONE / NEEDS HUMAN.