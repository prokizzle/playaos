import type { ErrorHandler } from "hono";

import { ApiError, TooManyRequestsError } from "../lib/errors.js";

/**
 * Global error handler for the Hono app.
 *
 * Maps known error classes to HTTP status codes and returns consistent
 * JSON error responses. Unknown errors return 500.
 */
export const errorHandler: ErrorHandler = (err, c) => {
  // biome-ignore lint/suspicious/noConsole: intentional server-side logging
  console.error(`[API Error] ${err.message}`, {
    name: err.name,
    stack: err.stack,
    path: c.req.path,
    method: c.req.method,
  });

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
