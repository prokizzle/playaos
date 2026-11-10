import { PlanLimitError } from "@playa-os/db/plan-limit-error";

import { isLockConflict, LOCK_CONFLICT_MESSAGE } from "../db/errors";
import { contractPreconditionMessage } from "../errors/contract-error";
import { ActionError } from "../errors/errors";
import { logError, logWarning } from "../errors/logger";
import type { ErrorCode } from "../errors/result";
import { apiError } from "./responses";

/** HTTP status for each action error code whose message is user-facing copy. */
const STATUS_BY_CODE: Partial<Record<ErrorCode, number>> = {
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  EVENT_READ_ONLY: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  CONFLICT: 409,
  EVENT_FULL: 409,
  PLAN_LIMIT: 403,
};

interface ThrownContext {
  /** Log tag, e.g. "member/shelter". */
  action: string;
  /** The 500 body for an unexpected error; its raw message is logged, never returned. */
  fallbackMessage: string;
}

/**
 * The portal REST routes' catch block (playa-0i3qp.11.2.38), the counterpart of withErrorHandling.
 * - A deadlock or serialization abort: 409 with LOCK_CONFLICT_MESSAGE and a warning, no Sentry.
 * - A contract precondition: 400 with its field message.
 * - An ActionError with user-facing copy, or a PlanLimitError: its status and message.
 * - Anything else: logged with logError, answered 500 with `fallbackMessage`.
 */
export function apiErrorFromThrown(error: unknown, ctx: ThrownContext): Response {
  if (isLockConflict(error)) {
    logWarning("Lock conflict: transaction aborted, safe to retry", { action: ctx.action });
    return apiError(LOCK_CONFLICT_MESSAGE, 409);
  }
  const contractMessage = contractPreconditionMessage(error);
  if (contractMessage !== null) return apiError(contractMessage, 400);
  // PlanLimitError (@playa-os/db) extends Error, not ActionError; recognize it as the logger does.
  const status =
    error instanceof ActionError || error instanceof PlanLimitError ? STATUS_BY_CODE[error.code] : undefined;
  if (status !== undefined && error instanceof Error) return apiError(error.message, status);
  logError(error, { action: ctx.action });
  return apiError(ctx.fallbackMessage, 500);
}
