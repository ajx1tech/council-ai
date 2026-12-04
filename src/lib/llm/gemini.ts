import { GoogleGenAI } from "@google/genai";
import { getServerEnv } from "@/lib/env";
import type { ProviderCallInput, ProviderResponse } from "@/lib/llm/types";

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/**
 * Calls Google Gemini via `@google/genai` requesting JSON output and returning raw text + token counts.
 */
export async function callGemini(
  model: string,
  req: ProviderCallInput
): Promise<ProviderResponse> {
  const apiKey = getServerEnv().GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const ai = new GoogleGenAI({ apiKey });

  const response = await ai.models.generateContent({
    model,
    contents: req.user,
    config: {
      systemInstruction: req.system,
      responseMimeType: "application/json",
      temperature: req.temperature,
      maxOutputTokens: req.maxOutputTokens,
      abortSignal: req.signal,
    },
  });

  const rawText = response.text ?? "";
  const usage = response.usageMetadata;

  const inputTokens =
    typeof usage?.promptTokenCount === "number"
      ? usage.promptTokenCount
      : estimateTokens(`${req.system}\n${req.user}`);

  const outputTokens =
    typeof usage?.candidatesTokenCount === "number"
      ? usage.candidatesTokenCount
      : estimateTokens(rawText);

  return {
    rawText,
    inputTokens,
    outputTokens,
  };
}
