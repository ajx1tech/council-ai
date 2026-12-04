import Groq from "groq-sdk";
import { getServerEnv } from "@/lib/env";
import type { ProviderCallInput, ProviderResponse } from "@/lib/llm/types";

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

function getErrorStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function isReasoningEffortRejection(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status !== 400) return false;
  const msg = getErrorMessage(err);
  return /reasoning_effort/i.test(msg) || /unsupported.*parameter/i.test(msg);
}

/**
 * Calls Groq chat completions requesting JSON output and returning raw text + token counts.
 */
export async function callGroq(
  model: string,
  req: ProviderCallInput
): Promise<ProviderResponse> {
  const apiKey = getServerEnv().GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured");
  }

  const client = new Groq({ apiKey, maxRetries: 0 });

  const systemContent = /\bjson\b/i.test(req.system)
    ? req.system
    : `${req.system}\n\nRespond strictly with valid JSON.`;

  const baseParams = {
    model,
    messages: [
      { role: "system" as const, content: systemContent },
      { role: "user" as const, content: req.user },
    ],
    response_format: { type: "json_object" as const },
    temperature: req.temperature,
    max_completion_tokens: req.maxOutputTokens,
  };

  const reasoningEffort: "low" | "medium" | undefined = model.startsWith(
    "openai/gpt-oss"
  )
    ? req.tier === "fast" || req.tier === "tiny"
      ? "low"
      : "medium"
    : undefined;

  const requestOptions = req.signal ? { signal: req.signal } : undefined;

  let completion;
  if (reasoningEffort) {
    try {
      completion = await client.chat.completions.create(
        { ...baseParams, reasoning_effort: reasoningEffort },
        requestOptions
      );
    } catch (err) {
      if (!isReasoningEffortRejection(err)) {
        throw err;
      }
      completion = await client.chat.completions.create(
        baseParams,
        requestOptions
      );
    }
  } else {
    completion = await client.chat.completions.create(
      baseParams,
      requestOptions
    );
  }

  const rawText = completion.choices[0]?.message?.content ?? "";
  const usage = completion.usage;

  const inputTokens =
    typeof usage?.prompt_tokens === "number"
      ? usage.prompt_tokens
      : estimateTokens(`${systemContent}\n${req.user}`);

  const outputTokens =
    typeof usage?.completion_tokens === "number"
      ? usage.completion_tokens
      : estimateTokens(rawText);

  return {
    rawText,
    inputTokens,
    outputTokens,
  };
}
