# CouncilAI Build Progress

- **P2_LLM_GATEWAY**: Created `src/lib/llm/{types,json-parse,gemini,groq,pricing,mock,router}.ts`, `scripts/check-models.mjs`, and `src/lib/__tests__/llm-router.test.ts`; verified `typecheck`, `lint`, `vitest` (15/15 passing), `next build`, and live `check-models.mjs` probe (`gemini-4-hydrogen`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b` OK; zero key leaks). Supports dynamic fallback chains (both `GEMINI_CHAIN_*`/`GROQ_CHAIN_*` and `GEMINI_PRO_CHAIN`/`GROQ_*` aliases), 403/404 dead-model circuit breaking, 429/5xx jittered backoff, provider semaphores, cross-provider `preferOppositeOf` routing, and 1-pass JSON/Zod repair.
- **P4_API_SAFETY_REPLAY**:
  - Created `src/lib/security.ts`, `src/lib/replays.ts`, `src/app/api/council/run/route.ts` (`runtime='nodejs'`, `maxDuration=300`), `src/app/api/packs/route.ts`, `src/app/api/replays/route.ts`, `scripts/record-run.ts`, `src/lib/__tests__/api-council.test.ts`, and recorded live runs in `data/recorded-runs/{public-policy,healthcare-ops,supply-chain}-0.json`.
  - Updated `src/lib/env.ts` (`LIVE_RUNS_PER_HOUR`), `src/lib/agents/engine.ts` (optional `wallTimeMs` override), and `next.config.ts` (removed `cacheComponents`/`partialPrefetching` so `runtime='nodejs'` builds in Next.js 16).
  - Verified `npm run verify` (`typecheck`, `eslint`, `vitest`, `next build --webpack`) and recorded live runs (`public-policy`: 203410ms/13 calls/\$0.070588, `healthcare-ops`: 142441ms/13 calls/\$0.039804, `supply-chain`: 109163ms/13 calls/\$0.013851).
  - Key notes: SSE route enforces Zod 20..1500 validation, HTML/control sanitization, timing-safe access-code gating with replay downgrade notices, per-IP sliding-window rate limiting, max-2 concurrency cap, 15s `: ping` heartbeats, and ~12s paced replays.
- **FAST_FIX_FALLBACK_SPEED**:
  - Updated `src/lib/llm/router.ts` (`fast`/`tiny` timeout `25000ms`, `deep` `60000ms`, `MAX_TRANSIENT_RETRIES = 1`, `RETRY_MAX_WAIT_MS = 1500`).
  - Updated `src/lib/agents/stages.ts` (capped Round-2 targeted rebuttals to max 2 specialists by highest critique severity).
  - Updated `scripts/record-run.ts` (`--all` skips existing `data/recorded-runs/<packId>-0.json` unless `--force`, with 10s pause between packs).
  - Verified `npm run verify` (`typecheck`, `eslint`, `vitest` 30/30, `next build --webpack`); `src/lib/contracts.ts` untouched.
