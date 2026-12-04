export interface ModelPricePer1M {
  input: number;
  output: number;
}

/**
 * Nov 2026 per-1M-token USD pricing table for cost estimation.
 */
export const MODEL_PRICING_PER_1M: Readonly<Record<string, ModelPricePer1M>> = {
  "gemini-4-carbon": { input: 2.0, output: 10.0 },
  "gemini-4-hydrogen": { input: 1.5, output: 7.5 },
  "gemini-3.8-flash": { input: 0.75, output: 3.75 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.1-pro-preview": { input: 2.0, output: 12.0 },
  "gemini-3-flash-preview": { input: 0.5, output: 3.0 },
  "openai/gpt-oss-120b": { input: 0.15, output: 0.6 },
  "openai/gpt-oss-20b": { input: 0.075, output: 0.3 },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
  "llama-3.1-8b-instant": { input: 0.05, output: 0.08 },
};

export function getModelPricing(model: string): ModelPricePer1M | null {
  const normalized = model.trim().replace(/^models\//, "");
  return MODEL_PRICING_PER_1M[normalized] ?? null;
}

/**
 * Estimates USD cost for a single LLM call. Returns 0 for unknown models.
 */
export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const price = getModelPricing(model);
  if (!price) {
    return 0;
  }
  const safeIn = Math.max(0, inputTokens);
  const safeOut = Math.max(0, outputTokens);
  const usd = (safeIn * price.input + safeOut * price.output) / 1_000_000;
  return Number(usd.toFixed(8));
}
