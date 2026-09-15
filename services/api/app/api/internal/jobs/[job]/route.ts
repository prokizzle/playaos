import { handle } from "hono/vercel";

import { app } from "../../../../../src/index";

/**
 * Scheduled job route (PLA-1185, ADR-089), split out of the `[[...route]]` catch-all
 * only so it can set its own `maxDuration`. Requests still go through the Hono app,
 * so the key middleware and structured logging apply as usual.
 *
 * `maxDuration` must be a literal for Next, and must equal
 * `ROUTE_MAX_DURATION_SECONDS` in `src/routes/internal/jobs.ts`, which sizes the job
 * lease. `src/routes/internal/jobs.test.ts` checks that.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = handle(app);
