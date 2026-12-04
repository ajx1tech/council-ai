import { z } from "zod";

const DEFAULT_CHAINS = {
  GEMINI_CHAIN_FAST: "gemini-2.5-flash-lite,gemini-2.5-flash",
  GEMINI_CHAIN_REASON: "gemini-2.5-flash,gemini-2.5-pro",
  GEMINI_CHAIN_DEEP: "gemini-2.5-pro,gemini-2.5-flash",
  GROQ_CHAIN_FAST: "llama-3.1-8b-instant,llama-3.3-70b-versatile",
  GROQ_CHAIN_REASON: "deepseek-r1-distill-llama-70b,llama-3.3-70b-versatile",
  GROQ_CHAIN_DEEP: "llama-3.3-70b-versatile,qwen/qwen3-32b",
} as const;

export type ChainName = keyof typeof DEFAULT_CHAINS;

const nonEmptyOptionalString = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().trim().optional()
);

const EnvSchema = z.object({
  GEMINI_API_KEY: nonEmptyOptionalString,
  GROQ_API_KEY: nonEmptyOptionalString,
  GEMINI_CHAIN_FAST: nonEmptyOptionalString,
  GEMINI_CHAIN_REASON: nonEmptyOptionalString,
  GEMINI_CHAIN_DEEP: nonEmptyOptionalString,
  GROQ_CHAIN_FAST: nonEmptyOptionalString,
  GROQ_CHAIN_REASON: nonEmptyOptionalString,
  GROQ_CHAIN_DEEP: nonEmptyOptionalString,
  COUNCIL_MOCK: nonEmptyOptionalString,
  COUNCIL_ACCESS_CODE: nonEmptyOptionalString,
  LIVE_RUNS_PER_HOUR: z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    z.coerce.number().int().positive().optional()
  ),
  COUNCIL_RATE_LIMIT_PER_HOUR: z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    z.coerce.number().int().positive().default(20)
  ),
});

export type ServerEnv = z.infer<typeof EnvSchema>;

export function getServerEnv(): ServerEnv {
  return EnvSchema.parse(process.env);
}

export function hasGemini(): boolean {
  return Boolean(getServerEnv().GEMINI_API_KEY);
}

export function hasGroq(): boolean {
  return Boolean(getServerEnv().GROQ_API_KEY);
}

export function isMock(): boolean {
  const val = getServerEnv().COUNCIL_MOCK?.toLowerCase();
  return val === "true" || val === "1";
}

export function getChain(name: ChainName): string[] {
  const env = getServerEnv();
  const raw = env[name] ?? DEFAULT_CHAINS[name];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function getAccessCode(): string | undefined {
  return getServerEnv().COUNCIL_ACCESS_CODE;
}

export function getRateLimitPerHour(): number {
  const env = getServerEnv();
  return env.LIVE_RUNS_PER_HOUR ?? env.COUNCIL_RATE_LIMIT_PER_HOUR;
}
