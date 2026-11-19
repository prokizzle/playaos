import { dbAdmin } from "@playa-os/db";
import { sql } from "drizzle-orm";

import { logger } from "./logger";

export type { DbSchema } from "@playa-os/db";

/**
 * Re-export the @playa-os/db singleton. Using the shared instance means:
 * - A single postgres-js connection pool (not two pointing at the same URL)
 * - checkPlanLimit / runWithOrgLock / runWithCapGate calls from tRPC handlers
 *   operate on the same pool as ctx.dbAdmin — future transaction-wrapped mutations
 *   won't silently fork onto a separate connection
 */
export { dbAdmin };

/**
 * Check database connectivity (for health checks).
 *
 * A failure logs the driver's error code and message (PLA-1158). Without them a 503 from
 * /status cannot tell a pooler auth timeout (EAUTHQUERY) from checkout exhaustion
 * (ECHECKOUTTIMEOUT) or a closed socket. The response body stays generic.
 */
export async function checkDbConnection(): Promise<boolean> {
  try {
    await dbAdmin.execute(sql`SELECT 1`);
    return true;
  } catch (err) {
    logger.error({ level: "error", event: "db_health_check_failed", ...describeDbError(err) });
    return false;
  }
}

/**
 * Read `code` and `message` from any object-shaped rejection, not only `Error` instances: some
 * drivers reject with plain `{ code, message }` objects, which `String(err)` turns into
 * "[object Object]".
 */
function describeDbError(err: unknown): { code?: string; message: string } {
  if (typeof err !== "object" || err === null) return { message: String(err) };
  const { code, message } = err as { code?: unknown; message?: unknown };
  return {
    code: code === undefined || code === null ? undefined : String(code),
    message: typeof message === "string" ? message : String(err),
  };
}
