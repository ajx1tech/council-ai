import type { LLMRequest } from "@/lib/llm/types";

export type MockHandler<T> = (req: LLMRequest<T>) => T | Promise<T>;

const mockRegistry = new Map<string, MockHandler<unknown>>();

export function registerMock<T>(tag: string, fn: MockHandler<T>): void {
  mockRegistry.set(tag, fn as MockHandler<unknown>);
}

export function getMock(tag: string): MockHandler<unknown> | undefined {
  return mockRegistry.get(tag);
}

export function clearMocks(): void {
  mockRegistry.clear();
}

/**
 * Simulates realistic 180-420ms mock latency while honoring AbortSignal cancellation.
 */
export function simulateMockLatency(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }

  const delayMs = 180 + Math.floor(Math.random() * 241);

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal?.reason));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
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
