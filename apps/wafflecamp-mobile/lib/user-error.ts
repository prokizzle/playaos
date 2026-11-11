import { logger } from '@/lib/logger';
import {
  ACTIVE_BIKE_RESERVATION_PATTERN,
  EMAIL_TOO_LONG_PATTERN,
  PICK_EVENT_TO_SAVE_PATTERN,
  sanitizeServerMessage,
} from '@/lib/server-message';

// Re-exported for hooks/use-bikes.ts, which matches on the raw message to decide
// whether to invalidate the reservation query.
export { ACTIVE_BIKE_RESERVATION_PATTERN };

const AUTH_UNKNOWN_REASON_PATTERN = /authorization attempt failed for an unknown reason/i;
const INVALID_CREDENTIALS_PATTERN = /invalid login credentials/i;

/** Expected user-facing conditions — noise in Sentry, so they log as warnings. */
const NON_FATAL_ERROR_PATTERNS: RegExp[] = [
  EMAIL_TOO_LONG_PATTERN,
  AUTH_UNKNOWN_REASON_PATTERN,
  INVALID_CREDENTIALS_PATTERN,
  ACTIVE_BIKE_RESERVATION_PATTERN,
  PICK_EVENT_TO_SAVE_PATTERN,
];

/**
 * Extract a user-friendly message from an error, logging the raw details to Sentry.
 * Returns a safe string that can be shown in alerts, toasts and error states.
 *
 * The raw text always reaches Sentry; only the returned string is sanitized.
 * See `lib/server-message.ts` for the allowlist policy.
 */
export function getUserErrorMessage(error: unknown, context: string, fallback: string): string {
  // AuthRetryableFetchError signals exhausted fetch retries — always a connectivity issue.
  // Check by name rather than instanceof to avoid importing Supabase internals.
  if (error instanceof Error && error.name === 'AuthRetryableFetchError') {
    logger.warn('Handled user error', { context, raw: error.message });
    return 'No internet connection. Please check your network and try again.';
  }

  const sanitized = sanitizeServerMessage(error, fallback);
  const isNonFatal = NON_FATAL_ERROR_PATTERNS.some((pattern) => pattern.test(sanitized.raw));

  if (isNonFatal) {
    logger.warn('Handled user error', { context, raw: sanitized.raw });
  } else {
    logger.captureException(error, { context });
  }

  return sanitized.text;
}
