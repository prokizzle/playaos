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

/** Substrings in SMTP messages that indicate a spam complaint */
const COMPLAINT_INDICATORS = ["complaint", "spam report", "abuse report", "arf feedback", "arf report"];

/** Substrings in SMTP messages that indicate a suppressed address */
const SUPPRESSION_INDICATORS = ["suppressed", "unsubscribed", "opt-out", "blocked"];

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
 * Classify an SMTP error as a permanent (non-retryable) failure.
 *
 * @param smtpCode  SMTP response code (e.g. 550, 450)
 * @param smtpMessage  Full SMTP diagnostic message
 * @returns failure class, or null if this is a transient error (retryable)
 */
export function classifyFailure(
  smtpCode: number | null,
  smtpMessage: string | null,
): "permanent_invalid" | "permanent_complaint" | "permanent_suppressed" | null {
  if (!smtpCode) return null;

  // Transient: 4xx = soft bounce — retryable
  if (smtpCode >= 400 && smtpCode < 500) return null;

  // Permanent: all 5xx = hard bounce — non-retryable
  if (smtpCode >= 500 && smtpCode < 600) {
    const msg = (smtpMessage ?? "").toLowerCase();

    // Spam complaint: damages sender reputation, must suppress immediately
    if (COMPLAINT_INDICATORS.some((i) => msg.includes(i))) {
      return "permanent_complaint";
    }

    // Suppressed address: already opted out or blocked
    if (SUPPRESSION_INDICATORS.some((i) => msg.includes(i))) {
      return "permanent_suppressed";
    }

    // Generic hard bounce: invalid address
    return "permanent_invalid";
  }

  // 4xx = transient (soft bounce) — retryable
  return null;
}

/**
 * Check if a failure classification means the address should be suppressed
 * (never retried again).
 */
export function isPermanentFailure(
  failureClass: "permanent_invalid" | "permanent_complaint" | "permanent_suppressed" | null,
): boolean {
  return failureClass !== null;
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
