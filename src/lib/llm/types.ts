import type { z } from "zod";
import type { CallMeta } from "@/lib/contracts";

export type LLMTier = "deep" | "fast" | "reason" | "tiny";

export type LLMProviderName = "gemini" | "groq";

export interface LLMRequest<T> {
  tier: LLMTier;
  tag: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  preferOppositeOf?: LLMProviderName;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  mock?: boolean;
}

export interface LLMResult<T> {
  data: T;
  meta: CallMeta;
}

export interface ProviderCallInput {
  tier: LLMTier;
  system: string;
  user: string;
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface ProviderResponse {
  rawText: string;
  inputTokens: number;
  outputTokens: number;
}
