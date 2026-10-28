/**
 * Drop expected production noise from Sentry. Values are generalized patterns —
 * never copy raw event payloads from Sentry into this file.
 */
const EXPECTED_ERROR_PATTERNS: RegExp[] = [
  /method .+ imported from "expo-calendar" is deprecated/i,
  /for security purposes, you can only request this after \d+ seconds/i,
  /missing or invalid authorization header/i,
  /notifications are not allowed for this application/i,
  /calling the 'getvaluewithkeyasync' function has failed/i,
  /user interaction is not allowed/i,
  /your session has expired\. please sign in again/i,
  /security_scan_validation_probe/i,
  // Supabase Realtime transport noise: the websocket drops on app backgrounding
  // and network changes, and realtime-js auto-reconnects. These are spurious,
  // not actionable bugs (see #411, spurious Realtime channel errors on background).
  /channel error: transport failure/i,
  // Only the benign backgrounding close codes (1000 normal, 1001 going away).
  // Deliberately NOT actionable closes like 1006 (abnormal) / 1011 (server error).
  /socket closed: 100[01]\b/i,
  /invalidjwttoken: token has expired/i,
];

// AbortError thrown when React Query cancels in-flight fetches before an OTA
// reload. Only expected inside the reload window — outside it an aborted
// request may be a real bug in any fetch consumer, so it must NOT live in
// EXPECTED_ERROR_PATTERNS.
const OTA_RELOAD_ABORT_PATTERN = /the user aborted a request/i;

let otaReloadInProgress = false;

/** Open the pre-reload window in which cancellation AbortErrors are expected. */
export function markOtaReloadInProgress(): void {
  otaReloadInProgress = true;
}

/** Close the window if the reload failed and the session keeps running. */
export function clearOtaReloadInProgress(): void {
  otaReloadInProgress = false;
}

const EXPECTED_SENTRY_CONTEXTS = new Set(['calendar-load-module']);

export function isExpectedSentryError(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  if (!normalized) return false;
  if (otaReloadInProgress && OTA_RELOAD_ABORT_PATTERN.test(normalized)) return true;
  return EXPECTED_ERROR_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function isExpectedSentryContext(context: unknown): boolean {
  return typeof context === 'string' && EXPECTED_SENTRY_CONTEXTS.has(context);
}
