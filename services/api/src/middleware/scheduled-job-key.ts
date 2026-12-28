import { checkBearer, MIN_KEY_LENGTH } from "@prokizzle/pg-cron-http-jobs";
import type { MiddlewareHandler } from "hono";

/** Shorter keys are treated as unset, so a placeholder value can't open the route. */
export const SCHEDULED_JOBS_KEY_MIN_LENGTH = MIN_KEY_LENGTH;

/**
 * Guards `/api/internal/jobs/*`, which pg_cron calls through pg_net with
 * `Authorization: Bearer <Vault scheduled_jobs_key>` (PLA-1185, ADR-089).
 *
 * - `SCHEDULED_JOBS_KEY` unset or too short → 503 `not_configured`. The route fails
 *   closed until the key is provisioned on `playa-os-api`.
 * - Wrong or missing bearer → 401.
 *
 * The comparison is @prokizzle/pg-cron-http-jobs' `checkBearer` (ADR-140): both sides are
 * SHA-256 hashed before `timingSafeEqual`, so a different-length token can neither throw nor
 * leak the key's length, and the expected key is trimmed of a pasted trailing newline.
 */
export function scheduledJobKey(): MiddlewareHandler {
  return async (c, next) => {
    const result = checkBearer(c.req.header("authorization"), process.env.SCHEDULED_JOBS_KEY);
    if (result === "not_configured") {
      return c.json({ error: "not_configured" }, 503);
    }
    if (result === "unauthorized") {
      return c.json({ error: "unauthorized" }, 401);
    }

    await next();
  };
}
