/**
 * Classifiers for Supabase Auth errors that are expected in production.
 *
 * Wrong passwords, captcha rejects, and rate limits are not application faults —
 * call sites should log a warning (or nothing) rather than paging Sentry.
 */

interface AuthErrorShape {
  code?: string;
  message?: string;
  status?: number;
}

function asAuthError(error: unknown): AuthErrorShape | null {
  if (!error || typeof error !== "object") return null;
  return error as AuthErrorShape;
}

/** Cloudflare Turnstile / captcha rejection from GoTrue. */
export function isCaptchaError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "captcha_failed" || e.code === "captcha_required") return true;
  return typeof e.message === "string" && /captcha/i.test(e.message);
}

/**
 * Wrong email/password on sign-in.
 *
 * Expected in normal use (typos) and the dominant signal during credential
 * stuffing — neither is an application fault.
 */
export function isInvalidCredentialsError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "invalid_credentials") return true;
  return typeof e.message === "string" && /invalid login credentials/i.test(e.message);
}

/** GoTrue rate / email-send throttling. */
export function isRateLimitError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "over_request_rate_limit" || e.code === "over_email_send_rate_limit") return true;
  return typeof e.message === "string" && /rate.?limit|too many/i.test(e.message);
}

/**
 * Sign-up / password-update rejections for a weak or previously-used password.
 * Expected user input — not an application fault (PLA-1091).
 */
export function isWeakOrReusedPasswordError(error: unknown): boolean {
  const e = asAuthError(error);
  if (!e) return false;
  if (e.code === "weak_password" || e.code === "same_password") return true;
  return (
    typeof e.message === "string" && /weak password|password.*leaked|previously used|same password/i.test(e.message)
  );
}
