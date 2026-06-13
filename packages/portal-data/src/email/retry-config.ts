/**
 * Email retry configuration (PLA-733).
 *
 * Backoff schedule per AWS SES guidance and cross-reference research:
 * - 6-step schedule aligned with SMTP soft-bounce deferral windows
 * - Jitter required to prevent thundering-herd synchronization
 * - Permanent failure classification gates entry into the schedule
 */

/** Backoff delays in milliseconds for each retry attempt (0-based retryCount) */
export const RETRY_BACKOFF_MS: readonly number[] = [
  60_000, // 1 minute
  300_000, // 5 minutes
  900_000, // 15 minutes
  3_600_000, // 1 hour
  21_600_000, // 6 hours
  86_400_000, // 24 hours
] as const;

/** Maximum number of retry attempts (derived from backoff schedule length) */
export const MAX_RETRIES = RETRY_BACKOFF_MS.length;

export { classifyFailure, type FailureClass, isPermanentFailure } from "./failure-classification";

/**
 * Compute the actual retry delay with jitter.
 * Uses ±50% randomization to prevent thundering-herd synchronization.
 *
 * @param retryCount 0-based retry attempt number (0 = first retry)
 * @returns delay in milliseconds, or -1 if max retries exceeded
 */
export function getBackoffDelay(retryCount: number): number {
  if (retryCount < 0 || retryCount >= MAX_RETRIES) return -1;

  const base = RETRY_BACKOFF_MS[retryCount]; // guaranteed in-bounds by guard above
  // Jitter: randomize within ±50% of the scheduled delay
  const min = Math.floor(base * 0.5);
  const max = Math.floor(base * 1.5);
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Compute the next_retry_at timestamp from a retry count.
 * @returns ISO timestamp string, or null if max retries exceeded
 */
export function getNextRetryAt(retryCount: number): string | null {
  const delay = getBackoffDelay(retryCount);
  if (delay < 0) return null;
  return new Date(Date.now() + delay).toISOString();
}
