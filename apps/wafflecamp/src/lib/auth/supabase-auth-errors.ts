/**
 * Classifiers for Supabase `AuthApiError`-shaped objects.
 *
 * Supabase auth surfaces several *expected* runtime conditions (rate limits,
 * captcha challenges, undeliverable email addresses) as thrown errors. These
 * are workflow-expected, not bugs — classifying them lets call sites log them
 * as warnings (Axiom only) instead of errors (which page Sentry).
 */

interface AuthErrorShape {
  code?: unknown;
  status?: unknown;
  message?: unknown;
}

function asAuthError(error: unknown): AuthErrorShape | null {
  if (!error || typeof error !== "object") return null;
  return error as AuthErrorShape;
}

/**
 * Message text for logging, with a fallback.
 *
 * The classifiers accept `unknown`, so a caller that classified an error can't
 * assume `error.message` is a string — logWarning/logError require one.
 */
export function authErrorMessage(error: unknown, fallback: string): string {
  const e = asAuthError(error);
  return typeof e?.message === "string" && e.message.length > 0 ? e.message : fallback;
}

/** Email send rate limit (HTTP 429 / `over_*_rate_limit`). */
export function isRateLimitError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit") return true;
  if (e.status === 429) return true;
  // Supabase sends "For security purposes, you can only request this after N
  // seconds." — the comma is optional across versions, so don't anchor on it.
  if (typeof e.message === "string" && /^for security purposes,? you can only request this after/i.test(e.message)) {
    return true;
  }
  if (typeof e.message === "string" && /rate limit/i.test(e.message)) return true;
  return false;
}

/** Captcha verification failure. */
export function isCaptchaError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "captcha_failed") return true;
  if (typeof e.message === "string" && /captcha/i.test(e.message)) return true;
  return false;
}

/**
 * Wrong email/password on sign-in.
 *
 * Expected in normal use (typos) and the dominant signal during credential
 * stuffing — neither is an application fault, so call sites log a warning
 * rather than paging Sentry on every failed attempt.
 */
export function isInvalidCredentialsError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "invalid_credentials") return true;
  return typeof e.message === "string" && /invalid login credentials/i.test(e.message);
}

/**
 * Password rejected by Supabase's strength policy (`AuthWeakPasswordError`).
 *
 * The policy (character classes, length) is enforced server-side and isn't
 * previewed in the form, so this fires on ordinary typing — user input, not an
 * application fault.
 */
export function isWeakPasswordError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "weak_password") return true;
  return typeof e.message === "string" && /password should contain|password is too weak/i.test(e.message);
}

/** Reuse of the current password on reset — expected, not a fault. */
export function isSamePasswordError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "same_password") return true;
  return typeof e.message === "string" && /new password should be different from the old password/i.test(e.message);
}

/**
 * SMTP rejection of an invalid / bounced recipient address.
 *
 * Supabase wraps custom-SMTP delivery failures as a generic
 * `code: "unexpected_failure"`, `status: 500` with a message like
 * "Error sending recovery email" or "Error sending confirmation email".
 * The message is the reliable signal — the code is shared with real failures.
 */
export function isEmailDeliveryError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  return typeof e.message === "string" && /error sending\b.*\bemail/i.test(e.message);
}
