import type { Context, MiddlewareHandler } from "hono";

// Side-effect import of the Hono ContextVariableMap augmentation.
import "../types/hono-env.js";

/**
 * Reads `x-request-id` from the incoming request, generating a fresh UUID if
 * absent. Stores the id on the Hono context (so handlers, error handler, and
 * the logging middleware can attach it to every log line) and echoes it back
 * on the response so callers can correlate client logs with server logs.
 *
 * Wire this BEFORE cors/logger/body-limit in src/index.ts so every other
 * middleware (including the global error handler) sees the id.
 */
export function requestId(): MiddlewareHandler {
  return async (c: Context, next) => {
    const incoming = c.req.header("x-request-id") ?? c.req.header("X-Request-Id");
    const id = incoming && incoming.length > 0 ? incoming : crypto.randomUUID();
    c.set("requestId", id);
    // Use c.header(), not c.res.headers.set() — the latter throws
    // TypeError on streaming responses (streamSSE, ReadableStream) where
    // the Response headers map is immutable. c.header() routes through
    // Hono's header-merging path that handles every response type.
    c.header("X-Request-Id", id);
    await next();
    // next() may have replaced c.res (e.g. a handler that returns a fresh
    // Response). Re-apply so the outgoing response always carries the id.
    c.header("X-Request-Id", id);
  };
}

// Hono ContextVariableMap is augmented in src/types/hono-env.ts so
// `c.get("requestId")` resolves to `string` in every file (including tests)
// without needing to import this file. (`.ts` not `.d.ts` so the module can
// also be runtime-imported with a side-effect import in callers that need
// to guarantee the augmentation is loaded.)
