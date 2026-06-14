import type { Context } from "hono";

import "../types/hono-env";

export function getRequestId(c: Context): string | undefined {
  return c.get("requestId") ?? c.req.header("x-request-id") ?? c.req.header("X-Request-Id") ?? undefined;
}

export function readApiKeyContext(c: Context) {
  return c.get("apiKey");
}
