import { ActionError } from "./errors";
import { logError } from "./logger";
import type { ErrorCode, Result } from "./result";
import { err } from "./result";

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

function categorizeError(error: unknown): ErrorCode {
  if (error instanceof ActionError) {
    return error.code;
  }
  return "UNKNOWN";
}
