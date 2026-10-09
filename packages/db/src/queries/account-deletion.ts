import { eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { accountDeletions } from "../schema/account-deletion";

/** Reject pending AND completed identities, including JWTs minted before Auth deletion. */
export async function isAccountDeletionPending(supabaseUserId: string): Promise<boolean> {
  // Before the first successful rollout there cannot be durable deletion claims.
  // Never cache this: a concurrently completed migration must activate the guard.
  const presence = await dbAdmin.execute<{ marker_exists: boolean }>(sql`
    SELECT to_regclass('public.account_deletions') IS NOT NULL AS marker_exists`);
  if (presence[0]?.marker_exists === false) {
    const history = await dbAdmin.execute<{ migration_recorded: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations
        WHERE version = ${"20261008190000"}) AS migration_recorded`);
    if (history[0]?.migration_recorded === false) return false;
    throw new Error("Account deletion migration is recorded or unverified, but its guard table is unavailable");
  }
  if (presence[0]?.marker_exists !== true) throw new Error("Account deletion guard availability could not be verified");
  const rows = await dbAdmin
    .select({ id: accountDeletions.supabaseUserId })
    .from(accountDeletions)
    .where(eq(accountDeletions.supabaseUserId, supabaseUserId))
    .limit(1);
  return rows.length > 0;
}
