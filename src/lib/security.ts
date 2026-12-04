import crypto from "node:crypto";
import { getRateLimitPerHour } from "@/lib/env";

export const MAX_SCENARIO_LENGTH = 1500;
export const MIN_SCENARIO_LENGTH = 20;
export const MAX_CONCURRENT_LIVE_RUNS = 2;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

/**
 * Strips HTML comments, script/style blocks, HTML/XML tags, and control characters
 * from user-supplied scenario text, then caps length at 1500 characters.
 */
export function sanitizeScenario(text: string): string {
  const withoutBlocks = text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");

  const withoutTags = withoutBlocks.replace(/<\/?[a-zA-Z][^>]*>/g, " ");

  const withoutControl = withoutTags.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g,
    ""
  );

  return withoutControl
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_SCENARIO_LENGTH)
    .trim();
}

/**
 * Constant-time string comparison backed by crypto.timingSafeEqual.
 * Compares SHA-256 digests so buffer lengths always match without leaking length via early return.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(a, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-memory sliding-window per-IP rate limiter.
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly windowMs: number = RATE_LIMIT_WINDOW_MS) {}

  private prune(ip: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const existing = this.hits.get(ip);
    if (!existing) return [];
    const active = existing.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      this.hits.delete(ip);
    } else if (active.length !== existing.length) {
      this.hits.set(ip, active);
    }
    return active;
  }

  check(ip: string, limit: number = getRateLimitPerHour(), now: number = Date.now()): RateLimitDecision {
    const active = this.prune(ip, now);
    if (active.length >= limit) {
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000)
      );
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    const updated = [...active, now];
    this.hits.set(ip, updated);
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - updated.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.hits.clear();
  }
}

/**
 * Non-blocking global concurrency semaphore for live council executions.
 */
export class LiveConcurrencySemaphore {
  private active = 0;

  constructor(private readonly maxConcurrent: number = MAX_CONCURRENT_LIVE_RUNS) {}

  tryAcquire(): (() => void) | null {
    if (this.active >= this.maxConcurrent) {
      return null;
    }
    this.active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
    };
  }

  getActiveCount(): number {
    return this.active;
  }

  reset(): void {
    this.active = 0;
  }
}

export const liveRateLimiter = new SlidingWindowRateLimiter();
export const liveConcurrencySemaphore = new LiveConcurrencySemaphore();

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}
