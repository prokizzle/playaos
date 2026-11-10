import { isLockConflict, LOCK_CONFLICT_MESSAGE } from "@playa-os/portal-infra/db/errors";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";

import {
  ApiError,
  ConflictError,
  EventFullError,
  EventReadOnlyError,
  TooManyRequestsError,
  ValidationError,
} from "../lib/errors";
import { logger } from "../lib/logger";
import { captureException } from "../lib/sentry";
import { getRequestId, readApiKeyContext } from "./error-handler-context";
import {
  buildProductionErrorLog,
  buildRateLimitHitLog,
  getErrorCode,
  getStatusCode,
  isProductionRuntime,
} from "./error-log-lines";
import { buildEventReadOnlyLog, isEventReadOnlyError } from "./event-read-only";
import { buildLockConflictLog } from "./lock-conflict";
// Pull in Hono ContextVariableMap augmentation so c.get("apiKey") /
// c.get("requestId") are typed (side-effect import only).
import "../types/hono-env";

/**
 * Global error handler for the Hono app.
 *
 * Maps known error classes to HTTP status codes and returns consistent
 * JSON error responses. Unknown errors return 500 and are forwarded to
 * Sentry (expected 4xx errors are NOT sent to Sentry — they'd drown out
 * real failures).
 */
/**
 * Hono rejects a malformed JSON body (400), and @hono/zod-openapi rejects a body whose
 * Content-Type the route does not declare (415), by throwing an HTTPException. Both are bad
 * client input, so report them as the API's 400 VALIDATION, not as a 500 sent to Sentry.
 */
const REQUEST_BODY_REJECTIONS = new Set([400, 415]);

function normalizeError(err: Error): Error {
  if (err instanceof HTTPException && REQUEST_BODY_REJECTIONS.has(err.status)) {
    return new ValidationError(err.message || "Invalid request body");
  }
  // A domain write refused for an archived event (ADR-128/132) is the API's 403 EVENT_READ_ONLY with
  // the domain message and event id, not a 500 sent to Sentry. A route-thrown API error passes as is.
  if (!(err instanceof ApiError) && isEventReadOnlyError(err)) {
    const eventId = (err as { extra?: { eventId?: unknown } }).extra?.eventId;
    return new EventReadOnlyError(err.message, typeof eventId === "string" ? eventId : undefined);
  }
  // A domain write refused for a full event (playa-0i3qp.11.59) is 409 EVENT_FULL with its seat
  // counts. Matched by code, like the read-only error, so a second portal-infra copy still maps.
  if (!(err instanceof ApiError) && (err as { code?: unknown }).code === "EVENT_FULL") {
    const extra = (err as { extra?: Record<string, unknown> }).extra;
    return new EventFullError(err.message, extra);
  }
  // A deadlock or serialization abort rolled the transaction back: 409 CONFLICT the client can
  // retry, with the shared copy, not a 500 sent to Sentry (playa-0i3qp.11.2.38).
  if (!(err instanceof ApiError) && isLockConflict(err)) return new ConflictError(LOCK_CONFLICT_MESSAGE);
  return err;
}

/** Embed bodies spell this code in lower_snake (`event_read_only`); every other code is unchanged. */
const EMBED_PATH_PREFIX = "/api/embed/";

function wireCode(err: ApiError, path: string): string {
  return err.code === "EVENT_READ_ONLY" && path.startsWith(EMBED_PATH_PREFIX) ? "event_read_only" : err.code;
}

export const errorHandler: ErrorHandler = (thrown, c) => {
  const err = normalizeError(thrown);
  const requestId = getRequestId(c);
  const apiKey = readApiKeyContext(c);

  if (isEventReadOnlyError(thrown)) {
    logger.warn(
      buildEventReadOnlyLog({
        requestId,
        method: c.req.method,
        path: c.req.path,
        orgId: apiKey?.orgId,
        keyId: apiKey?.keyId,
      }),
    );
  }

  if (!(thrown instanceof ApiError) && isLockConflict(thrown)) {
    logger.warn(
      buildLockConflictLog({
        requestId,
        method: c.req.method,
        path: c.req.path,
        orgId: apiKey?.orgId,
        keyId: apiKey?.keyId,
      }),
    );
  }

  if (isProductionRuntime(process.env)) {
    logger.error({
      level: "error",
      event: "api_error",
      ...buildProductionErrorLog({
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: getStatusCode(err),
        errorCode: getErrorCode(err),
        errorClass: err.name,
      }),
    });
  } else {
    // Non-prod (dev + preview): keep full diagnostics — message + stack — on top
    // of the same status/errorCode fields the prod line carries, so the log shape
    // is consistent across environments.
    logger.error({
      level: "error",
      event: "api_error",
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: getStatusCode(err),
      errorCode: getErrorCode(err),
      errorClass: err.name,
      message: err.message,
      name: err.name,
      stack: err.stack,
    });
  }

  if (err instanceof ApiError) {
    if (err instanceof TooManyRequestsError) {
      c.header("Retry-After", String(err.retryAfterSeconds));
      // Per-key rate-limit hit: warn-level structured log so log-search can
      // answer "how often is each key throttled" without a DB writes-on-429.
      logger.warn(
        buildRateLimitHitLog({
          method: c.req.method,
          path: c.req.path,
          requestId,
          orgId: apiKey?.orgId,
          keyId: apiKey?.keyId,
          retryAfterSeconds: err.retryAfterSeconds,
        }),
      );
    }
    return c.json(
      {
        error: err.message,
        code: wireCode(err, c.req.path),
        ...(err.extra ? { details: err.extra } : {}),
      },
      err.statusCode as 400 | 401 | 403 | 404 | 409 | 429 | 500,
    );
  }

  // Unknown errors — forward to Sentry with request metadata so the issue
  // is grouped per-route. ApiError subclasses (expected 4xx) are skipped to
  // avoid Sentry noise.
  captureException(err, {
    requestId,
    method: c.req.method,
    path: c.req.path,
    orgId: apiKey?.orgId,
    keyId: apiKey?.keyId,
  });

  return c.json(
    {
      error: "Internal server error",
      code: "UNKNOWN" as const,
    },
    500,
  );
};
