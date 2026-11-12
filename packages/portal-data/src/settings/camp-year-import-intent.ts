import type { Tx } from "@playa-os/db";
import { migrationIdMap } from "@playa-os/db/schema/bm-sync";
import { and, eq, like } from "drizzle-orm";

/**
 * The platform importer records each camp year it provisions in the org's `migration_id_map`, as
 * `<year>:<source status>` → the year's event id, in the transaction that creates the year
 * (`openImportedCampYear`'s `onCreated`). Nothing else writes this key, so a year created by the
 * admin lifecycle, the backfill or an earlier import never has one.
 */
export const CAMP_YEAR_INTENT_KEY = "camp_years:import_intent";

/**
 * Why the terminal step must be refused for this year, or null when it may run (playa-0i3qp.11.5.13).
 * The terminal step is finalizing the year or archiving its event. The importer never completes a
 * year, and archiving cannot be undone, so a year the importer provisioned must not be archived from
 * the portal or the API while its rows are unverified.
 *
 * Call it after the lifecycle's year lock. The importer writes the intent under the same org lock,
 * so this check and an import that provisions the year cannot interleave. The read uses
 * `migration_id_map_org_source_table_idx` (org_id, source_table).
 */
export async function unverifiedImportedYearBlocker(tx: Tx, orgId: string, year: number): Promise<string | null> {
  const [intent] = await tx
    .select({ id: migrationIdMap.id })
    .from(migrationIdMap)
    .where(
      and(
        eq(migrationIdMap.orgId, orgId),
        eq(migrationIdMap.sourceTable, CAMP_YEAR_INTENT_KEY),
        like(migrationIdMap.sourceUuid, `${year}:%`),
      ),
    )
    .limit(1);
  return intent ? unverifiedImportedYearMessage(year) : null;
}

/** The admin-facing refusal for an imported year's terminal step; true before the console offers it. */
export function unverifiedImportedYearMessage(year: number): string {
  return (
    `Camp year ${year} was imported and has rows still to verify, so it cannot be finalized or archived here. ` +
    "Imported years are finalized under Org > Import in the platform console; that step is not available yet."
  );
}
