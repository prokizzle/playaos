import { sql } from "drizzle-orm";

import type { Tx } from "./plan-limits";

/**
 * Transaction-local GUC that marks a write to the legacy annual tables (`member_camp_years`,
 * `camp_years`) as coming from a sanctioned writer (playa-0i3qp.11.5.10). The guard triggers from
 * `20261111100000_legacy_annual_write_guard.sql` log every unflagged write to
 * `public.legacy_annual_write_audit`; a later migration turns the log into a reject.
 *
 * Sanctioned writers: `writeAnnualMirror`, the camp-year lifecycle, the platform migration
 * importer, accounts merge and account deletion. Integration-test fixtures that write the tables
 * directly go through `withLegacyAnnualSeed` (`@playa-os/db/testing/legacy-annual-seed`), never a
 * session-level `SET`.
 */
export const LEGACY_MIRROR_SETTING = "playaos.legacy_mirror";

/** Flag the rest of this transaction as a sanctioned legacy annual write (`set_config(..., true)`). */
export async function flagLegacyMirrorWrite(tx: Pick<Tx, "execute">): Promise<void> {
  await tx.execute(sql`SELECT set_config(${LEGACY_MIRROR_SETTING}, 'on', true)`);
}
