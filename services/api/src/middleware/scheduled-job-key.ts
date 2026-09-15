import type { MiddlewareHandler } from "hono";

import { createHash, timingSafeEqual } from "node:crypto";

/** Shorter keys are treated as unset, so a placeholder value can't open the route. */
export const SCHEDULED_JOBS_KEY_MIN_LENGTH = 32;

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Guards `/api/internal/jobs/*`, which pg_cron calls through pg_net with
 * `Authorization: Bearer <Vault scheduled_jobs_key>` (PLA-1185, ADR-089).
 *
 * - `SCHEDULED_JOBS_KEY` unset or too short → 503 `not_configured`. The route fails
 *   closed until the key is provisioned on `playa-os-api`.
 * - Wrong or missing bearer → 401.
 *
 * Both sides are SHA-256 hashed before `timingSafeEqual`, so the buffers are always
 * 32 bytes: a different-length token can neither throw a RangeError nor leak the
 * key's length through an early return.
 */
export function scheduledJobKey(): MiddlewareHandler {
  return async (c, next) => {
    // Trimmed, so a value pasted into Vercel with a trailing newline still matches.
    const expected = process.env.SCHEDULED_JOBS_KEY?.trim();
    if (!expected || expected.length < SCHEDULED_JOBS_KEY_MIN_LENGTH) {
      return c.json({ error: "not_configured" }, 503);
    }

    const header = c.req.header("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
    if (!timingSafeEqual(sha256(token), sha256(expected))) {
      return c.json({ error: "unauthorized" }, 401);
    }

    await next();
  };
}
