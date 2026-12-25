import { sql } from "drizzle-orm";

import { dbAdmin } from "./client";
import { organizations } from "./schema/schema";
import type { Tx } from "./tx";

/**
 * Opens a transaction and takes a row-level lock on the org (`SELECT … FOR
 * UPDATE`), then hands the transaction to `action`. Every concurrent caller for
 * the same org blocks here until the first one commits, so work that reads and
 * then writes org-scoped rows inside `action` sees committed state instead of
 * stale pre-lock data (no TOCTOU race).
 */
export async function runWithOrgLock<T>(orgId: string, action: (tx: Tx) => Promise<T>): Promise<T> {
  return dbAdmin.transaction(async (tx) => {
    // Row-level lock on the org — all concurrent mutations for this org
    // block here until the first one commits.
    const [orgRow] = await tx.execute(sql`SELECT id FROM ${organizations} WHERE id = ${orgId} FOR UPDATE`);
    if (!orgRow) throw new Error(`Organization not found: ${orgId}`);
    return action(tx as Tx);
  });
}
