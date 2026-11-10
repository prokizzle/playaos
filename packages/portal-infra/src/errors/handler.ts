import { isLockConflict, LOCK_CONFLICT_MESSAGE } from "../db/errors";
import { contractPreconditionMessage } from "./contract-error";
import { ActionError } from "./errors";
import { logError, logWarning } from "./logger";
import type { ErrorCode, Result } from "./result";
import { ERROR_CODES, err } from "./result";

type ActionContext = {
  action: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

/**
 * Generic copy shown to users when the underlying error message is not safe
 * to render (unexpected failures, raw database/query errors). The real error
 * is still logged via logError() for diagnosis.
 */
export const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";

// Codes whose messages are intentional, user-facing business-rule copy and
// are safe to render directly (validation hints, permission/auth notices,
// not-found, conflicts, plan-limit upsells). Everything else — UNKNOWN and
// DATABASE in particular — carries raw exception text and must be replaced
// with GENERIC_ERROR_MESSAGE before it reaches the UI.
const USER_SAFE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "EVENT_READ_ONLY",
  "EVENT_FULL",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  "PLAN_LIMIT",
]);

/**
 * Wraps an async action with standardized error handling.
 * - Catches all errors
 * - Logs via environment-aware logger
 * - Returns consistent Result<T> shape, sanitizing unsafe error messages so
 *   raw exception/database text is never surfaced to users.
 */
export async function withErrorHandling<T>(fn: () => Promise<T>, ctx: ActionContext): Promise<Result<T>> {
  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    // A ContractError precondition is a user-facing validation failure (missing
    // required fields, invalid ranges on legacy records), not a bug: return it
    // as VALIDATION and log a warning instead of shipping it to Sentry.
    const contractMessage = contractPreconditionMessage(error);
    if (contractMessage !== null) {
      logWarning(contractMessage, ctx);
      return err(contractMessage, "VALIDATION");
    }

    // A deadlock or serialization abort rolled the whole transaction back: a retryable CONFLICT
    // with shared copy and a warning, not a Sentry event (ADR-001, playa-0i3qp.11.2.38).
    if (isLockConflict(error)) {
      logWarning("Lock conflict: transaction aborted, safe to retry", ctx);
      return err(LOCK_CONFLICT_MESSAGE, "CONFLICT");
    }

    logError(error, ctx);

    const code = categorizeError(error);
    const rawMessage = error instanceof Error ? error.message : String(error);
    const message = USER_SAFE_CODES.has(code) ? rawMessage : GENERIC_ERROR_MESSAGE;

    return err(message, code);
  }
}

// Derived from the ERROR_CODES tuple in ./result so a new code added there
// is automatically recognized here — no parallel runtime list to keep in sync.
const KNOWN_ERROR_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>(ERROR_CODES);

function categorizeError(error: unknown): ErrorCode {
  if (error instanceof ActionError) {
    return error.code;
  }
  // Duck-typed: external error classes (e.g., @playa-os/db's PlanLimitError)
  // can't extend our portal-only ActionError, so they expose the same
  // `code` field shape and are recognized here. Restricted to KNOWN_ERROR_CODES
  // so a stray Error with an unrelated `code` field can't poison the categorization.
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string" &&
    KNOWN_ERROR_CODES.has((error as { code: ErrorCode }).code)
  ) {
    return (error as { code: ErrorCode }).code;
  }
  return "UNKNOWN";
}
