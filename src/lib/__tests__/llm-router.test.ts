import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { extractAndValidateJSON, formatZodError } from "@/lib/llm/json-parse";
import { clearMocks, registerMock } from "@/lib/llm/mock";
import { estimateCostUsd } from "@/lib/llm/pricing";
import { callLLM, clearDeadModels, getDeadModels } from "@/lib/llm/router";

const { mockGenerateContent, mockGroqCreate } = vi.hoisted(() => ({
  mockGenerateContent: vi.fn(),
  mockGroqCreate: vi.fn(),
}));

vi.mock("@google/genai", () => {
  class GoogleGenAI {
    models = {
      generateContent: mockGenerateContent,
    };
  }
  return { GoogleGenAI };
});

vi.mock("groq-sdk", () => {
  class Groq {
    chat = {
      completions: {
        create: mockGroqCreate,
      },
    };
  }
  return { default: Groq };
});

const SampleSchema = z.object({
  answer: z.string().min(1),
  count: z.number().int().positive(),
});

const ORIGINAL_ENV = { ...process.env };

function setupTestEnv(): void {
  process.env.GEMINI_API_KEY = "test-gemini-key";
  process.env.GROQ_API_KEY = "test-groq-key";
  process.env.COUNCIL_MOCK = "false";
  process.env.GEMINI_CHAIN_DEEP = "gemini-4-carbon,gemini-3.8-flash";
  process.env.GEMINI_CHAIN_FAST = "gemini-3.5-flash-lite,gemini-3.1-flash-lite";
  process.env.GROQ_CHAIN_FAST = "openai/gpt-oss-20b,llama-3.1-8b-instant";
  process.env.GROQ_CHAIN_REASON = "openai/gpt-oss-120b,llama-3.3-70b-versatile";
  delete process.env.GEMINI_PRO_CHAIN;
  delete process.env.GEMINI_FAST_CHAIN;
  delete process.env.GROQ_MAIN;
  delete process.env.GROQ_REASON;
  delete process.env.GROQ_TINY;
}

describe("extractAndValidateJSON & pricing", () => {
  it("strips <think> tags, markdown fences, and prose around JSON", () => {
    const raw = `<think>Let me analyze this step by step.\n{"wrong": 1}</think>
Here is your result:
\`\`\`json
{
  "answer": "Use {braces} safely",
  "count": 7
}
\`\`\`
Hope that helps!`;

    const res = extractAndValidateJSON(raw, SampleSchema);
    expect(res).toEqual({
      ok: true,
      data: { answer: "Use {braces} safely", count: 7 },
    });
  });

  it("formats Zod validation errors concisely", () => {
    const res = extractAndValidateJSON('{"answer":"","count":-3}', SampleSchema);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe("validation");
      expect(res.error).toContain("answer");
      expect(res.error).toContain("count");
    }

    const parsed = SampleSchema.safeParse({ answer: "", count: 0 });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(formatZodError(parsed.error)).toContain("answer:");
    }
  });

  it("calculates Nov 2026 model pricing and returns 0 for unknown models", () => {
    expect(estimateCostUsd("gemini-4-carbon", 1_000_000, 500_000)).toBe(7);
    expect(estimateCostUsd("gemini-4-hydrogen", 1_000_000, 1_000_000)).toBe(9);
    expect(estimateCostUsd("openai/gpt-oss-120b", 1_000_000, 1_000_000)).toBe(0.75);
    expect(estimateCostUsd("llama-3.1-8b-instant", 1_000_000, 1_000_000)).toBe(0.13);
    expect(estimateCostUsd("unknown-model-x", 50_000, 10_000)).toBe(0);
  });
});

describe("callLLM router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDeadModels();
    clearMocks();
    setupTestEnv();
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env = { ...ORIGINAL_ENV };
  });

  it("marks 404 models dead and fails over immediately without retrying", async () => {
    const notFoundErr = Object.assign(new Error("404 model_not_found"), {
      status: 404,
    });
    mockGenerateContent
      .mockRejectedValueOnce(notFoundErr)
      .mockResolvedValueOnce({
        text: JSON.stringify({ answer: "fallback-ok", count: 2 }),
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 25 },
      });

    const first = await callLLM({
      tier: "deep",
      tag: "test-404",
      system: "You are helpful.",
      user: "Give answer.",
      schema: SampleSchema,
    });

    expect(first.data).toEqual({ answer: "fallback-ok", count: 2 });
    expect(first.meta.provider).toBe("gemini");
    expect(first.meta.model).toBe("gemini-3.8-flash");
    expect(first.meta.fallbackFrom).toBe("gemini-4-carbon");
    expect(first.meta.attempts).toBe(2);
    expect(getDeadModels()).toContain("gemini:gemini-4-carbon");

    // Second call skips dead gemini-4-carbon immediately without calling it.
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({ answer: "direct-second", count: 3 }),
      usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10 },
    });

    const second = await callLLM({
      tier: "deep",
      tag: "test-404-cached",
      system: "You are helpful.",
      user: "Give answer.",
      schema: SampleSchema,
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
    expect(second.meta.model).toBe("gemini-3.8-flash");
    expect(second.meta.attempts).toBe(1);
    expect(second.meta.fallbackFrom).toBe("gemini-4-carbon");
  });

  it("retries 429 with backoff and succeeds on the same model", async () => {
    vi.useFakeTimers();
    const rateLimitErr = Object.assign(new Error("429 Too Many Requests"), {
      status: 429,
    });

    mockGroqCreate
      .mockRejectedValueOnce(rateLimitErr)
      .mockResolvedValueOnce({
        choices: [
          { message: { content: JSON.stringify({ answer: "recovered", count: 5 }) } },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      });

    const promise = callLLM({
      tier: "fast",
      tag: "test-429",
      system: "Return JSON",
      user: "Hi",
      schema: SampleSchema,
    });

    await vi.runAllTimersAsync();
    const res = await promise;

    expect(res.data).toEqual({ answer: "recovered", count: 5 });
    expect(res.meta.provider).toBe("groq");
    expect(res.meta.model).toBe("openai/gpt-oss-20b");
    expect(res.meta.attempts).toBe(2);
    expect(res.meta.fallbackFrom).toBeNull();
    expect(mockGroqCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "openai/gpt-oss-20b",
        reasoning_effort: "low",
      }),
      expect.anything()
    );
  });

  it("performs one repair retry when <think> + invalid Zod JSON is returned", async () => {
    mockGroqCreate
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content:
                '<think>I will output string count</think>{"answer":"draft","count":"bad"}',
            },
          },
        ],
        usage: { prompt_tokens: 80, completion_tokens: 20 },
      })
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content:
                '<think>Fixed</think>```json\n{"answer":"repaired","count":9}\n```',
            },
          },
        ],
        usage: { prompt_tokens: 140, completion_tokens: 25 },
      });

    const res = await callLLM({
      tier: "reason",
      tag: "test-repair",
      system: "Return JSON",
      user: "Analyze scenario",
      schema: SampleSchema,
    });

    expect(res.data).toEqual({ answer: "repaired", count: 9 });
    expect(res.meta.model).toBe("openai/gpt-oss-120b");
    expect(res.meta.attempts).toBe(2);
    expect(res.meta.inputTokens).toBe(220);
    expect(res.meta.outputTokens).toBe(45);
    expect(res.meta.fallbackFrom).toBeNull();

    // Verify repair prompt contained the Zod error message.
    const secondCallBody = mockGroqCreate.mock.calls[1][0] as {
      messages: Array<{ role: string; content: string }>;
      reasoning_effort?: string;
    };
    expect(secondCallBody.reasoning_effort).toBe("medium");
    expect(secondCallBody.messages[1].content).toContain("count:");
  });

  it("routes preferOppositeOf provider first while preserving fallbacks", async () => {
    // deep normally starts with Gemini; preferOppositeOf="gemini" must try Groq first.
    mockGroqCreate.mockResolvedValueOnce({
      choices: [
        { message: { content: JSON.stringify({ answer: "groq-audit", count: 1 }) } },
      ],
      usage: { prompt_tokens: 60, completion_tokens: 15 },
    });

    const res = await callLLM({
      tier: "deep",
      tag: "auditor",
      preferOppositeOf: "gemini",
      system: "Audit JSON",
      user: "Check brief",
      schema: SampleSchema,
    });

    expect(res.meta.provider).toBe("groq");
    expect(res.meta.model).toBe("openai/gpt-oss-120b");
    expect(mockGenerateContent).not.toHaveBeenCalled();

    // If Groq fails completely, still falls back to Gemini.
    mockGroqCreate.mockRejectedValue(
      Object.assign(new Error("404 model_not_found"), { status: 404 })
    );
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({ answer: "gemini-fallback", count: 4 }),
      usageMetadata: { promptTokenCount: 70, candidatesTokenCount: 20 },
    });

    const fallbackRes = await callLLM({
      tier: "deep",
      tag: "auditor-fallback",
      preferOppositeOf: "gemini",
      system: "Audit JSON",
      user: "Check brief",
      schema: SampleSchema,
    });

    expect(fallbackRes.meta.provider).toBe("gemini");
    expect(fallbackRes.meta.model).toBe("gemini-4-carbon");
    expect(fallbackRes.meta.fallbackFrom).toBe("openai/gpt-oss-120b");
  });

  it("cancels immediately on AbortSignal without retrying or failing over", async () => {
    const controller = new AbortController();

    mockGroqCreate.mockImplementationOnce(
      (_body: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          opts?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted by user");
            err.name = "AbortError";
            reject(err);
          });
          controller.abort();
        })
    );

    await expect(
      callLLM({
        tier: "fast",
        tag: "test-abort",
        system: "Return JSON",
        user: "Run",
        schema: SampleSchema,
        signal: controller.signal,
      })
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(mockGroqCreate).toHaveBeenCalledTimes(1);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("executes registered mocks with simulated latency when COUNCIL_MOCK=true", async () => {
    process.env.COUNCIL_MOCK = "true";
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;

    registerMock("mock-tag", () => ({ answer: "mocked", count: 10 }));

    const res = await callLLM({
      tier: "fast",
      tag: "mock-tag",
      system: "sys",
      user: "usr",
      schema: SampleSchema,
    });

    expect(res.data).toEqual({ answer: "mocked", count: 10 });
    expect(res.meta.provider).toBe("mock");
    expect(res.meta.estCostUsd).toBe(0);
    expect(res.meta.latencyMs).toBeGreaterThanOrEqual(170);
  });
});
