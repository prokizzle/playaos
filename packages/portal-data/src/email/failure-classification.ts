export type FailureClass = "permanent_invalid" | "permanent_complaint" | "permanent_suppressed";

/** Substrings in SMTP messages that indicate a spam complaint */
const COMPLAINT_INDICATORS = ["complaint", "spam report", "abuse report", "arf feedback", "arf report"];

/** Substrings in SMTP messages that indicate a suppressed address */
const SUPPRESSION_INDICATORS = ["suppressed", "unsubscribed", "opt-out", "blocked"];

/**
 * Classify an SMTP error as a permanent (non-retryable) failure.
 *
 * @param smtpCode  SMTP response code (e.g. 550, 450)
 * @param smtpMessage  Full SMTP diagnostic message
 * @returns failure class, or null if this is a transient error (retryable)
 */
export function classifyFailure(smtpCode: number | null, smtpMessage: string | null): FailureClass | null {
  if (smtpCode === null) return null;

  // Transient: 4xx = soft bounce — retryable
  if (smtpCode >= 400 && smtpCode < 500) return null;

  // Permanent: all 5xx = hard bounce — non-retryable
  if (smtpCode >= 500 && smtpCode < 600) {
    const msg = (smtpMessage ?? "").toLowerCase();

    // Spam complaint: damages sender reputation, must suppress immediately
    if (COMPLAINT_INDICATORS.some((indicator) => msg.includes(indicator))) {
      return "permanent_complaint";
    }

    // Suppressed address: already opted out or blocked
    if (SUPPRESSION_INDICATORS.some((indicator) => msg.includes(indicator))) {
      return "permanent_suppressed";
    }

    // Generic hard bounce: invalid address
    return "permanent_invalid";
  }

  return null;
}

/**
 * Check if a failure classification means the address should be suppressed
 * (never retried again).
 */
export function isPermanentFailure(failureClass: FailureClass | null): boolean {
  return failureClass !== null;
}
