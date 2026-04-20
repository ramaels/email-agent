/**
 * Shared auth utilities.
 * Provider-specific implementations live in pi-extension/src/outlook/ and gmail/.
 */

export { TokenBundle } from "../types/index.js";

/**
 * Determines if a stored token bundle is expired (or will expire within the
 * given threshold).
 *
 * @param bundle - The token bundle to check.
 * @param thresholdMs - How many milliseconds before actual expiry to treat the
 *   token as expired. Defaults to 5 minutes.
 */
export function isTokenExpired(
  bundle: { expiresAt: number },
  thresholdMs = 5 * 60 * 1000
): boolean {
  return Date.now() >= bundle.expiresAt - thresholdMs;
}

/**
 * Computes a safe keytar account key from provider and account ID.
 *
 * @param provider - "outlook" | "gmail"
 * @param accountId - Unique account identifier.
 * @returns Composite key string.
 */
export function buildCacheKey(provider: string, accountId: string): string {
  // Sanitise inputs to avoid key-injection
  const safeProvider = provider.replace(/[^a-z0-9-]/gi, "");
  const safeId = accountId.replace(/[^a-z0-9-_]/gi, "");
  return `${safeProvider}:${safeId}:tokens`;
}

/**
 * Exponential backoff helper for polling loops (device-code flows).
 *
 * @param attempt - Zero-based attempt index.
 * @param baseMs - Base delay in milliseconds. Default 1000.
 * @param capMs - Maximum delay in milliseconds. Default 30 000.
 */
export function backoffDelay(
  attempt: number,
  baseMs = 1_000,
  capMs = 30_000
): number {
  return Math.min(baseMs * 2 ** attempt, capMs);
}
