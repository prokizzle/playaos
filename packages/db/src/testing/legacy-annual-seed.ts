import { sql } from "drizzle-orm";
import type postgres from "postgres";

import type { dbAdmin } from "../client";
import { LEGACY_MIRROR_SETTING } from "../legacy-mirror";
import type { Tx } from "../plan-limits";

/**
 * The only way an integration test may write `member_camp_years` or `camp_years` directly
 * (playa-0i3qp.11.5.10). It flags the write the way a sanctioned writer does, with a
 * transaction-local `set_config(..., true)`, so the legacy annual write guard does not count the
 * fixture. src/__tests__/legacy-annual-seed-ratchet.test.ts fails on a direct write outside it.
 *
 * Never a session-level `SET` on a client the code under test shares: that would also flag a
 * production writer that lost its own flag, which is exactly what the guard exists to catch.
 *
 * - A client (`postgres()` or `dbAdmin`): opens a transaction, flags it, runs `fn`.
 * - A postgres-js transaction already in progress: flags a savepoint around `fn` and restores the
 *   previous value before releasing it, so statements after `fn` in that transaction are not
 *   flagged. If `fn` throws, the savepoint rollback reverts the flag too.
 */
export function withLegacyAnnualSeed<T>(
  client: postgres.Sql | postgres.TransactionSql,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T>;
export function withLegacyAnnualSeed<T>(
  db: Pick<typeof dbAdmin, "transaction">,
  fn: (tx: Tx) => Promise<T>,
): Promise<T>;
export async function withLegacyAnnualSeed<T>(
  client: postgres.Sql | postgres.TransactionSql | Pick<typeof dbAdmin, "transaction">,
  // biome-ignore lint/suspicious/noExplicitAny: the overloads above type each client's callback.
  fn: (tx: any) => Promise<T>,
): Promise<T> {
  // Property access, not `in`: dbAdmin is a lazy Proxy with only a `get` trap, so `in` sees its
  // empty target. postgres-js clients are callable; a Drizzle database is not.
  if (typeof client !== "function") {
    const db = client as Pick<typeof dbAdmin, "transaction">;
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config(${LEGACY_MIRROR_SETTING}, 'on', true)`);
      return fn(tx);
    });
  }
  if (typeof (client as Partial<postgres.TransactionSql>).savepoint === "function") {
    const tx = client as postgres.TransactionSql;
    return (await tx.savepoint(async (sp) => {
      const [previous] = await sp<{ value: string | null }[]>`
        SELECT current_setting(${LEGACY_MIRROR_SETTING}, true) AS value`;
      await sp`SELECT set_config(${LEGACY_MIRROR_SETTING}, 'on', true)`;
      const result = await fn(sp);
      await sp`SELECT set_config(${LEGACY_MIRROR_SETTING}, ${previous?.value ?? ""}, true)`;
      return result;
    })) as T;
  }
  return (await (client as postgres.Sql).begin(async (tx) => {
    await tx`SELECT set_config(${LEGACY_MIRROR_SETTING}, 'on', true)`;
    return fn(tx);
  })) as T;
}
