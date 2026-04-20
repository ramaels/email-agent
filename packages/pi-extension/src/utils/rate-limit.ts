/**
 * Client-side token-bucket rate limiter.
 *
 * Respects approximate Graph and Gmail API quotas:
 *   - Microsoft Graph: ~4 req/s per account (conservative)
 *   - Gmail: ~5 req/s per account (conservative)
 *
 * Usage:
 *   await rateLimiter.acquire("gmail:gmail1");
 *   // ... make API call ...
 */

const DEFAULT_RPS = parseInt(process.env["RATE_LIMIT_RPS"] ?? "4", 10);

interface Bucket {
  tokens: number;
  lastRefillMs: number;
}

class TokenBucketRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly rps: number;

  constructor(rps = DEFAULT_RPS) {
    this.rps = rps;
  }

  /**
   * Acquires a token for the given key, waiting if necessary.
   * Resolves when the caller may proceed.
   *
   * @param key - Bucket key, typically `provider:accountId`.
   */
  async acquire(key: string): Promise<void> {
    const bucket = this.getOrCreate(key);
    this.refill(bucket);

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return;
    }

    // Wait until next token is available
    const waitMs = Math.ceil((1 - bucket.tokens) * (1000 / this.rps));
    await delay(waitMs);
    this.refill(bucket);
    bucket.tokens = Math.max(0, bucket.tokens - 1);
  }

  private getOrCreate(key: string): Bucket {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.rps, lastRefillMs: Date.now() };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  private refill(bucket: Bucket): void {
    const now = Date.now();
    const elapsed = now - bucket.lastRefillMs;
    const added = (elapsed / 1000) * this.rps;
    bucket.tokens = Math.min(this.rps, bucket.tokens + added);
    bucket.lastRefillMs = now;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Singleton rate limiter shared across all tools. */
export const rateLimiter = new TokenBucketRateLimiter();
