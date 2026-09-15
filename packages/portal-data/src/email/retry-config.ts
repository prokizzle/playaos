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

/**
 * The scheduled (all-camps) run only sends rows that became due within this window (PLA-1185).
 * Older pending rows wait for an admin Retry, which resets `next_retry_at` to now, so a long
 * outage never sends months-late mail automatically. The per-org path ignores the window.
 * `cron_email_retry()` and `cron_scheduled_job_alerts()` hardcode the same `interval '24 hours'`.
 */
export const RETRY_AUTO_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Hard cap on one re-send in the retry executor, whatever the provider (PLA-1185). SMTP has socket
 * timeouts of its own, but the Resend SDK has none and the SES client retries, so the executor
 * races each send against this. It bounds how far a scheduled run can go past its deadline
 * (`maxOverrunMs` in services/api's job registry). A send that loses the race counts as a failed
 * attempt. The provider may still deliver it, so the next attempt can duplicate that one message.
 */
export const RETRY_SEND_TIMEOUT_MS = 20_000;

/**
 * A row claimed `in_progress` whose `updated_at` is older than this is treated as abandoned
 * (the process died mid-send) and released by the next run. It is far longer than any live
 * send can hold a claim: `RETRY_SEND_TIMEOUT_MS`, inside the route's 60 s maxDuration.
 * `cron_email_retry()` hardcodes the same `interval '15 minutes'` to open its gate for such a claim.
 */
export const RETRY_CLAIM_TIMEOUT_MS = 15 * 60 * 1000;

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
