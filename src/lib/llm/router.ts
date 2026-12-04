import {
  getChain,
  hasGemini,
  hasGroq,
  isMock,
  type ChainName,
} from "@/lib/env";
import { callGemini } from "@/lib/llm/gemini";
import { callGroq } from "@/lib/llm/groq";
import { extractAndValidateJSON } from "@/lib/llm/json-parse";
import { getMock, simulateMockLatency } from "@/lib/llm/mock";
import { estimateCostUsd } from "@/lib/llm/pricing";
import type {
  LLMProviderName,
  LLMRequest,
  LLMResult,
  LLMTier,
  ProviderCallInput,
  ProviderResponse,
} from "@/lib/llm/types";

interface ChainCandidate {
  provider: LLMProviderName;
  model: string;
}

class Semaphore {
  private active = 0;
  private readonly queue: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
    cleanup: () => void;
  }> = [];

  constructor(private readonly maxPermits: number) {}

  acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(createAbortError(signal.reason));
    }

    if (this.active < this.maxPermits) {
      this.active++;
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.queue.indexOf(waiter);
        if (idx !== -1) {
          this.queue.splice(idx, 1);
        }
        reject(createAbortError(signal?.reason));
      };

      const waiter = {
        resolve,
        reject,
        cleanup: () => {
          signal?.removeEventListener("abort", onAbort);
        },
      };

      signal?.addEventListener("abort", onAbort, { once: true });
      this.queue.push(waiter);
    });
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) {
      this.active++;
      next.cleanup();
      next.resolve();
    }
  }
}

class AttemptTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`LLM attempt timed out after ${timeoutMs}ms`);
    this.name = "AttemptTimeoutError";
  }
}

const providerSemaphores: Record<LLMProviderName, Semaphore> = {
  groq: new Semaphore(3),
  gemini: new Semaphore(2),
};

const deadModels = new Set<string>();

const MAX_TRANSIENT_RETRIES = 1;
const RETRY_BASE_MS = 500;
const RETRY_MAX_WAIT_MS = 1500;

export function clearDeadModels(): void {
  deadModels.clear();
}

export function getDeadModels(): string[] {
  return [...deadModels];
}

function deadModelKey(provider: LLMProviderName, model: string): string {
  return `${provider}:${model}`;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const err = new Error(
    typeof reason === "string" && reason.length > 0 ? reason : "Operation aborted"
  );
  err.name = "AbortError";
  return err;
}

function isAbortError(err: unknown): boolean {
  if (err instanceof Error && err.name === "AbortError") {
    return true;
  }
  return false;
}

function getErrorStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null) {
    if ("status" in err && typeof (err as { status?: unknown }).status === "number") {
      return (err as { status: number }).status;
    }
    if (
      "statusCode" in err &&
      typeof (err as { statusCode?: unknown }).statusCode === "number"
    ) {
      return (err as { statusCode: number }).statusCode;
    }
  }
  return undefined;
}

function getErrorCode(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function isDeadModelError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 403 || status === 404) {
    return true;
  }
  const code = getErrorCode(err).toLowerCase();
  if (code === "model_not_found" || code === "decommissioned") {
    return true;
  }
  const msg = getErrorMessage(err).toLowerCase();
  return (
    msg.includes("model_not_found") ||
    msg.includes("decommissioned") ||
    msg.includes("model not found") ||
    msg.includes("is not found for api version") ||
    msg.includes("does not exist or you do not have access") ||
    /\b(403|404)\b/.test(msg)
  );
}

function isTransientError(err: unknown): boolean {
  if (err instanceof AttemptTimeoutError) {
    return true;
  }
  const status = getErrorStatus(err);
  if (status === 429 || (status !== undefined && status >= 500 && status <= 599)) {
    return true;
  }
  const code = getErrorCode(err).toUpperCase();
  if (
    code === "ETIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "EAI_AGAIN" ||
    code === "ECONNREFUSED"
  ) {
    return true;
  }
  const msg = getErrorMessage(err).toLowerCase();
  return (
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("overloaded") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("fetch failed") ||
    /\b(429|500|502|503|504)\b/.test(msg)
  );
}

function readChainList(primary: ChainName, alias: string): string[] {
  const primaryVal = process.env[primary]?.trim();
  if (primaryVal) {
    return getChain(primary);
  }
  const aliasVal = process.env[alias]?.trim();
  if (aliasVal) {
    return aliasVal
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }
  return getChain(primary);
}

function resolveTierCandidates(
  tier: LLMTier,
  preferOppositeOf?: LLMProviderName
): ChainCandidate[] {
  const chainSpecs: Array<{
    provider: LLMProviderName;
    primary: ChainName;
    alias: string;
  }> = (() => {
    switch (tier) {
      case "deep":
        return [
          { provider: "gemini", primary: "GEMINI_CHAIN_DEEP", alias: "GEMINI_PRO_CHAIN" },
          { provider: "groq", primary: "GROQ_CHAIN_REASON", alias: "GROQ_REASON" },
          { provider: "gemini", primary: "GEMINI_CHAIN_FAST", alias: "GEMINI_FAST_CHAIN" },
        ];
      case "fast":
        return [
          { provider: "groq", primary: "GROQ_CHAIN_FAST", alias: "GROQ_MAIN" },
          { provider: "gemini", primary: "GEMINI_CHAIN_FAST", alias: "GEMINI_FAST_CHAIN" },
          { provider: "groq", primary: "GROQ_CHAIN_REASON", alias: "GROQ_REASON" },
        ];
      case "reason":
        return [
          { provider: "groq", primary: "GROQ_CHAIN_REASON", alias: "GROQ_REASON" },
          { provider: "gemini", primary: "GEMINI_CHAIN_DEEP", alias: "GEMINI_PRO_CHAIN" },
          { provider: "gemini", primary: "GEMINI_CHAIN_FAST", alias: "GEMINI_FAST_CHAIN" },
        ];
      case "tiny":
        return [
          { provider: "groq", primary: "GROQ_CHAIN_FAST", alias: "GROQ_TINY" },
          { provider: "gemini", primary: "GEMINI_CHAIN_FAST", alias: "GEMINI_FAST_CHAIN" },
        ];
    }
  })();

  const geminiReady = hasGemini();
  const groqReady = hasGroq();

  const seen = new Set<string>();
  const candidates: ChainCandidate[] = [];

  for (const spec of chainSpecs) {
    if (spec.provider === "gemini" && !geminiReady) continue;
    if (spec.provider === "groq" && !groqReady) continue;

    const models = readChainList(spec.primary, spec.alias);
    for (const model of models) {
      const key = deadModelKey(spec.provider, model);
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ provider: spec.provider, model });
    }
  }

  if (preferOppositeOf) {
    const opposite = candidates.filter((c) => c.provider !== preferOppositeOf);
    const same = candidates.filter((c) => c.provider === preferOppositeOf);
    return [...opposite, ...same];
  }

  return candidates;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal?.reason));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function computeBackoffMs(retryIndex: number): number {
  const exponential = RETRY_BASE_MS * 2 ** retryIndex;
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(RETRY_MAX_WAIT_MS, exponential + jitter);
}

async function invokeProviderAttempt(
  provider: LLMProviderName,
  model: string,
  input: ProviderCallInput,
  timeoutMs: number
): Promise<ProviderResponse> {
  const semaphore = providerSemaphores[provider];
  await semaphore.acquire(input.signal);

  const timeoutController = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort(new AttemptTimeoutError(timeoutMs));
  }, timeoutMs);

  const onCallerAbort = () => {
    timeoutController.abort(input.signal?.reason);
  };
  input.signal?.addEventListener("abort", onCallerAbort, { once: true });

  try {
    const attemptInput: ProviderCallInput = {
      ...input,
      signal: timeoutController.signal,
    };

    const callPromise =
      provider === "gemini"
        ? callGemini(model, attemptInput)
        : callGroq(model, attemptInput);

    return await callPromise;
  } catch (err) {
    if (input.signal?.aborted) {
      throw createAbortError(input.signal.reason);
    }
    if (timedOut) {
      throw new AttemptTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onCallerAbort);
    semaphore.release();
  }
}

async function executeMockCall<T>(
  req: LLMRequest<T>,
  startedAt: number
): Promise<LLMResult<T>> {
  const handler = getMock(req.tag);
  if (!handler) {
    throw new Error(`Mock mode enabled, but no mock registered for tag "${req.tag}"`);
  }

  await simulateMockLatency(req.signal);
  if (req.signal?.aborted) {
    throw createAbortError(req.signal.reason);
  }

  const rawResult = await handler(req as LLMRequest<unknown>);
  const validated = req.schema.safeParse(rawResult);
  let data: T;

  if (validated.success) {
    data = validated.data;
  } else if (typeof rawResult === "string") {
    const extracted = extractAndValidateJSON(rawResult, req.schema);
    if (!extracted.ok) {
      throw new Error(`Mock validation failed for "${req.tag}": ${extracted.error}`);
    }
    data = extracted.data;
  } else {
    throw new Error(`Mock validation failed for "${req.tag}": ${validated.error.message}`);
  }

  const inputTokens = Math.ceil((req.system.length + req.user.length) / 4);
  const outputTokens = Math.ceil(JSON.stringify(data).length / 4);

  return {
    data,
    meta: {
      provider: "mock",
      model: "mock",
      latencyMs: Math.max(1, Date.now() - startedAt),
      inputTokens,
      outputTokens,
      attempts: 1,
      fallbackFrom: null,
      estCostUsd: 0,
    },
  };
}

/**
 * Routes an LLM structured-JSON call across configured Gemini and Groq fallback chains
 * with dead-model circuit breaking, 429/5xx backoff retries, concurrency limiting,
 * per-call timeouts, and one-shot JSON/Zod repair retry.
 */
export async function callLLM<T>(req: LLMRequest<T>): Promise<LLMResult<T>> {
  const startedAt = Date.now();

  if (req.signal?.aborted) {
    throw createAbortError(req.signal.reason);
  }

  if (req.mock || isMock()) {
    return executeMockCall(req, startedAt);
  }

  const candidates = resolveTierCandidates(req.tier, req.preferOppositeOf);
  if (candidates.length === 0) {
    throw new Error(
      `No LLM providers configured for tier "${req.tier}". Set GEMINI_API_KEY and/or GROQ_API_KEY or enable COUNCIL_MOCK=true.`
    );
  }

  const timeoutMs =
    req.timeoutMs ??
    (req.tier === "deep" ? 60_000 : req.tier === "reason" ? 40_000 : 25_000);
  const primaryModel = candidates[0].model;

  let totalAttempts = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let lastError: unknown = null;

  const invokeWithTransientRetries = async (
    provider: LLMProviderName,
    model: string,
    userPrompt: string
  ): Promise<ProviderResponse> => {
    for (let retry = 0; retry <= MAX_TRANSIENT_RETRIES; retry++) {
      if (req.signal?.aborted) {
        throw createAbortError(req.signal.reason);
      }

      totalAttempts++;
      try {
        return await invokeProviderAttempt(
          provider,
          model,
          {
            tier: req.tier,
            system: req.system,
            user: userPrompt,
            temperature: req.temperature,
            maxOutputTokens: req.maxOutputTokens,
            signal: req.signal,
          },
          timeoutMs
        );
      } catch (err) {
        if (req.signal?.aborted || isAbortError(err)) {
          throw createAbortError(req.signal?.reason ?? err);
        }
        if (isDeadModelError(err)) {
          deadModels.add(deadModelKey(provider, model));
          throw err;
        }
        if (isTransientError(err) && retry < MAX_TRANSIENT_RETRIES) {
          await sleepWithAbort(computeBackoffMs(retry), req.signal);
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Exhausted retries for ${provider}:${model}`);
  };

  for (let idx = 0; idx < candidates.length; idx++) {
    const { provider, model } = candidates[idx];
    const modelKey = deadModelKey(provider, model);

    if (deadModels.has(modelKey)) {
      continue;
    }

    if (req.signal?.aborted) {
      throw createAbortError(req.signal.reason);
    }

    try {
      const firstRes = await invokeWithTransientRetries(provider, model, req.user);
      totalInputTokens += firstRes.inputTokens;
      totalOutputTokens += firstRes.outputTokens;

      const firstValidation = extractAndValidateJSON(firstRes.rawText, req.schema);
      if (firstValidation.ok) {
        return {
          data: firstValidation.data,
          meta: {
            provider,
            model,
            latencyMs: Math.max(1, Date.now() - startedAt),
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            attempts: totalAttempts,
            fallbackFrom: idx > 0 ? primaryModel : null,
            estCostUsd: estimateCostUsd(model, totalInputTokens, totalOutputTokens),
          },
        };
      }

      // Perform ONE repair retry on the same model appending the exact validation/parse error.
      const repairPrompt = `${req.user}\n\n[JSON REPAIR REQUIRED]\nYour previous output failed ${
        firstValidation.kind === "validation" ? "schema validation" : "JSON parsing"
      } with this exact error:\n${firstValidation.error}\n\nRespond ONLY with valid JSON matching the schema.`;

      const repairRes = await invokeWithTransientRetries(
        provider,
        model,
        repairPrompt
      );
      totalInputTokens += repairRes.inputTokens;
      totalOutputTokens += repairRes.outputTokens;

      const repairValidation = extractAndValidateJSON(
        repairRes.rawText,
        req.schema
      );
      if (repairValidation.ok) {
        return {
          data: repairValidation.data,
          meta: {
            provider,
            model,
            latencyMs: Math.max(1, Date.now() - startedAt),
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            attempts: totalAttempts,
            fallbackFrom: idx > 0 ? primaryModel : null,
            estCostUsd: estimateCostUsd(model, totalInputTokens, totalOutputTokens),
          },
        };
      }

      lastError = new Error(
        `Model ${provider}:${model} failed JSON validation after repair retry: ${repairValidation.error}`
      );
    } catch (err) {
      if (req.signal?.aborted || isAbortError(err)) {
        throw createAbortError(req.signal?.reason ?? err);
      }
      lastError = err;
    }
  }

  throw new Error(
    `All LLM candidates failed for tag "${req.tag}" (tier=${req.tier}): ${getErrorMessage(
      lastError ?? "No healthy models remaining"
    )}`
  );
}
