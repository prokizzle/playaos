import { dbAdmin } from "@playa-os/db";
import { sql } from "drizzle-orm";

export type { DbSchema } from "@playa-os/db";

/**
 * Re-export the @playa-os/db singleton. Using the shared instance means:
 * - A single postgres-js connection pool (not two pointing at the same URL)
 * - checkPlanLimit / runWithOrgLock / runWithCapGate calls from tRPC handlers
 *   operate on the same pool as ctx.dbAdmin — future transaction-wrapped mutations
 *   won't silently fork onto a separate connection
 */
export { dbAdmin };

/** Check database connectivity (for health checks) */
export async function checkDbConnection(): Promise<boolean> {
  try {
    await dbAdmin.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}
