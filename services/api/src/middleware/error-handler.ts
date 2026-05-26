import type { ErrorHandler } from "hono";

import { ApiError, TooManyRequestsError } from "../lib/errors.js";

function getStatusCode(err: Error) {
  return err instanceof ApiError ? err.statusCode : 500;
}

function getErrorCode(err: Error) {
  return err instanceof ApiError ? err.code : "UNKNOWN";
}

function getRequestId(c: Parameters<ErrorHandler>[1]) {
  return c.req.header("x-request-id") ?? c.req.header("X-Request-Id") ?? undefined;
}

/**
 * Global error handler for the Hono app.
 *
 * Maps known error classes to HTTP status codes and returns consistent
 * JSON error responses. Unknown errors return 500.
 */
export const errorHandler: ErrorHandler = (err, c) => {
  if (process.env.NODE_ENV === "production") {
    // biome-ignore lint/suspicious/noConsole: intentional server-side logging
    console.error("[API Error]", {
      requestId: getRequestId(c),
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

  // Unknown errors
  return c.json(
    {
      error: "Internal server error",
      code: "UNKNOWN" as const,
    },
    500,
  );
};
