import type { Tx } from "@playa-os/db";
import { migrationIdMap } from "@playa-os/db/schema/bm-sync";
import { and, eq, inArray, like } from "drizzle-orm";

/**
 * The platform importer records each camp year it provisions in the org's `migration_id_map`, as
 * `<year>:<source status>` → the year's event id, in the transaction that creates the year
 * (`openImportedCampYear`'s `onCreated`). Nothing else writes this key, so a year created by the
 * admin lifecycle, the backfill or an earlier import never has one.
 */
export const CAMP_YEAR_INTENT_KEY = "camp_years:import_intent";

/**
 * The operator's finalize under Org > Import records a verified year as `<year>` → the year's event
 * id, in the transaction that completes it (`completeImportedCampYear`'s `onCompleted`). Its presence
 * lifts {@link unverifiedImportedYearBlocker} for that year; the intent record stays as history.
 */
export const CAMP_YEAR_VERIFIED_KEY = "camp_years:import_verified";

/** Record that the operator verified this imported year. Idempotent: a second call writes nothing. */
export async function recordImportedYearVerified(tx: Tx, orgId: string, year: number, eventId: string) {
  await tx
    .insert(migrationIdMap)
    .values({ orgId, sourceTable: CAMP_YEAR_VERIFIED_KEY, sourceUuid: String(year), targetId: eventId })
    .onConflictDoNothing({ target: [migrationIdMap.orgId, migrationIdMap.sourceTable, migrationIdMap.sourceUuid] });
}

/** Whether the operator has verified this imported year. */
export async function importedYearVerified(tx: Tx, orgId: string, year: number): Promise<boolean> {
  const [row] = await tx
    .select({ id: migrationIdMap.id })
    .from(migrationIdMap)
    .where(
      and(
        eq(migrationIdMap.orgId, orgId),
        eq(migrationIdMap.sourceTable, CAMP_YEAR_VERIFIED_KEY),
        eq(migrationIdMap.sourceUuid, String(year)),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * Why the terminal step must be refused for this year, or null when it may run (playa-0i3qp.11.5.13).
 * The terminal step is finalizing the year or archiving its event. The importer never completes a
 * year, and archiving cannot be undone, so a year the importer provisioned must not be archived from
 * the portal or the API while its rows are unverified.
 *
 * It refuses only while the year has an intent record and no verified record.
 *
 * Call it after the lifecycle's year lock. The importer writes the intent under the same org lock,
 * so this check and an import that provisions the year cannot interleave. The read uses
 * `migration_id_map_org_source_table_idx` (org_id, source_table).
 */
export async function unverifiedImportedYearBlocker(tx: Tx, orgId: string, year: number): Promise<string | null> {
  if (!(await hasImportIntent(tx, orgId, year))) return null;
  return (await importedYearVerified(tx, orgId, year)) ? null : unverifiedImportedYearMessage(year);
}

/** The org's imported years no operator has verified: {@link unverifiedImportedYearBlocker}'s rule, as a list. */
export async function unverifiedImportedYears(db: Pick<Tx, "select">, orgId: string): Promise<number[]> {
  const rows = await db
    .select({ key: migrationIdMap.sourceTable, source: migrationIdMap.sourceUuid })
    .from(migrationIdMap)
    .where(
      and(
        eq(migrationIdMap.orgId, orgId),
        inArray(migrationIdMap.sourceTable, [CAMP_YEAR_INTENT_KEY, CAMP_YEAR_VERIFIED_KEY]),
      ),
    );
  const yearsOf = (key: string) =>
    new Set(rows.filter((row) => row.key === key).map((row) => Number.parseInt(row.source, 10)));
  const verified = yearsOf(CAMP_YEAR_VERIFIED_KEY);
  return [...yearsOf(CAMP_YEAR_INTENT_KEY)].filter((year) => !verified.has(year));
}

/** Whether the importer created this year: it has an intent record (`CAMP_YEAR_INTENT_KEY`). */
export async function hasImportIntent(tx: Tx, orgId: string, year: number): Promise<boolean> {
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
  return !!intent;
}

/** The admin-facing refusal for an imported year's terminal step. */
export function unverifiedImportedYearMessage(year: number): string {
  return (
    `Camp year ${year} was imported and has rows still to verify, so it cannot be finalized or archived here. ` +
    "A platform admin verifies and finalizes imported years under Org > Import in the platform console."
  );
}
