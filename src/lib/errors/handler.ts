import { ActionError } from "./errors";
import { logError } from "./logger";
import type { ErrorCode, Result } from "./result";
import { ERROR_CODES, err } from "./result";

type ActionContext = {
  action: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

/**
 * Wraps an async action with standardized error handling.
 * - Catches all errors
 * - Logs via environment-aware logger
 * - Returns consistent Result<T> shape
 */
export async function withErrorHandling<T>(fn: () => Promise<T>, ctx: ActionContext): Promise<Result<T>> {
  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    logError(error, ctx);

    return err(message, categorizeError(error));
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
