import type { Context, ErrorHandler } from "hono";

import { ApiError, TooManyRequestsError } from "../lib/errors.js";
import { captureException } from "../lib/sentry.js";
// Pull in Hono ContextVariableMap augmentation so c.get("apiKey") /
// c.get("requestId") are typed (side-effect import only).
import "../types/hono-env.js";

function getStatusCode(err: Error) {
  return err instanceof ApiError ? err.statusCode : 500;
}

function getErrorCode(err: Error) {
  return err instanceof ApiError ? err.code : "UNKNOWN";
}

function getRequestId(c: Context): string | undefined {
  // requestId middleware always sets this on every request — header fallback
  // is defensive (e.g. an error thrown before the middleware ran, which
  // shouldn't be possible with current wiring but is cheap to support).
  return c.get("requestId") ?? c.req.header("x-request-id") ?? c.req.header("X-Request-Id") ?? undefined;
}

function readApiKeyContext(c: Context) {
  return c.get("apiKey");
}

/**
 * Global error handler for the Hono app.
 *
 * Maps known error classes to HTTP status codes and returns consistent
 * JSON error responses. Unknown errors return 500 and are forwarded to
 * Sentry (expected 4xx errors are NOT sent to Sentry — they'd drown out
 * real failures).
 */
export const errorHandler: ErrorHandler = (err, c) => {
  const requestId = getRequestId(c);
  const apiKey = readApiKeyContext(c);

  // Prefer VERCEL_ENV because Vercel sets NODE_ENV=production for both
  // preview AND production deploys, so the old NODE_ENV-only check redacted
  // preview-deploy logs. Fall back to NODE_ENV when VERCEL_ENV is unset
  // (Railway / Docker / `pnpm start`) so non-Vercel prod runs still redact
  // instead of leaking stacks.
  const isProduction =
    process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production");

  if (isProduction) {
    // biome-ignore lint/suspicious/noConsole: intentional server-side logging
    console.error("[API Error]", {
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: getStatusCode(err),
      errorCode: getErrorCode(err),
      errorClass: err.name,
    });
  } else {
    // biome-ignore lint/suspicious/noConsole: intentional server-side logging
    console.error(`[API Error] ${err.message}`, {
      name: err.name,
      stack: err.stack,
      path: c.req.path,
      method: c.req.method,
    });
  }

  if (err instanceof ApiError) {
    if (err instanceof TooManyRequestsError) {
      c.header("Retry-After", String(err.retryAfterSeconds));
      // Per-key rate-limit hit: warn-level structured log so log-search can
      // answer "how often is each key throttled" without a DB writes-on-429.
      // biome-ignore lint/suspicious/noConsole: structured rate-limit log
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "rate_limit_hit",
          timestamp: new Date().toISOString(),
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
        code: err.code,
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
