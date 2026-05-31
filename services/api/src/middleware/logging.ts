import type { Context, MiddlewareHandler } from "hono";

import { ApiError } from "../lib/errors.js";
// Pull in the Hono ContextVariableMap augmentation so c.get("apiKey") /
// c.set("apiKey", …) are typed everywhere this module (and its tests) loads.
import "../types/hono-env.js";

/**
 * Requests slower than this threshold (ms) get an additional warn-level
 * `slow_request` log line so they're easy to slice out in log search.
 * Slow requests usually trace to slow queries — wiring drizzle's `logger`
 * option for per-query timings is a follow-up that needs packages/db
 * changes (see PR description).
 */
export const SLOW_REQUEST_THRESHOLD_MS = 1000;

interface RequestLogLine {
  level: "info" | "warn";
  timestamp: string;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  requestId: string | undefined;
  orgId?: string;
  keyId?: string;
}

interface SlowRequestLogLine extends Omit<RequestLogLine, "level"> {
  level: "warn";
  event: "slow_request";
}

function readApiKeyContext(c: Context) {
  return c.get("apiKey");
}

/**
 * Structured-JSON request logging — replaces hono/logger. Emits one
 * `console.log` line per request with method, path, status, duration_ms,
 * requestId, and (when an API key was resolved) orgId + keyId. Logs at
 * `warn` level for 4xx/5xx responses so log-based alerts can filter on
 * level without parsing status codes.
 *
 * Also emits a separate `slow_request` warn line when the request exceeds
 * SLOW_REQUEST_THRESHOLD_MS, so slow endpoints surface in log search
 * without needing to scan every info line.
 */
export function requestLogger(): MiddlewareHandler {
  return async (c: Context, next) => {
    const start = Date.now();
    let thrownStatus: number | undefined;
    try {
      await next();
    } catch (err) {
      // Downstream threw — Hono will route to onError (which sets c.res), but
      // c.res may not be set yet at this point. Read the real status from the
      // thrown ApiError when possible so 4xx auth/validation/rate-limit
      // errors don't get mis-tagged as 500s in logs; fall back to 500 for
      // unknown errors. Then rethrow so onError still runs. Without this
      // try/finally the request never gets a log line at all and
      // slow-request detection is bypassed for failures — exactly the
      // failures we most need to see.
      thrownStatus = err instanceof ApiError ? err.statusCode : 500;
      throw err;
    } finally {
      const duration_ms = Date.now() - start;
      const status = thrownStatus ?? c.res.status;
      const apiKey = readApiKeyContext(c);

      const line: RequestLogLine = {
        level: status >= 400 ? "warn" : "info",
        timestamp: new Date().toISOString(),
        method: c.req.method,
        path: c.req.path,
        status,
        duration_ms,
        requestId: c.get("requestId"),
        ...(apiKey?.orgId ? { orgId: apiKey.orgId } : {}),
        ...(apiKey?.keyId ? { keyId: apiKey.keyId } : {}),
      };

      // biome-ignore lint/suspicious/noConsole: structured request log
      console.log(JSON.stringify(line));

      if (duration_ms > SLOW_REQUEST_THRESHOLD_MS) {
        const slow: SlowRequestLogLine = {
          level: "warn",
          event: "slow_request",
          timestamp: line.timestamp,
          method: line.method,
          path: line.path,
          status: line.status,
          duration_ms,
          requestId: line.requestId,
          ...(line.orgId ? { orgId: line.orgId } : {}),
          ...(line.keyId ? { keyId: line.keyId } : {}),
        };
        // biome-ignore lint/suspicious/noConsole: structured slow-request log
        console.warn(JSON.stringify(slow));
      }
    }
  };
}
