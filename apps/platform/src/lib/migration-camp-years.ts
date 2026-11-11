/**
 * The importer's `member_camp_years` port (playa-0i3qp.11.5.16): source annual rows become event
 * participation through `importMemberCampYears`, never a direct `member_camp_years` insert.
 *
 * Durable state lives in the org's `migration_id_map`, which outlives any one migration session:
 * - each written row maps its source id to its participation id under the table's own key;
 * - each year the import provisioned is recorded under {@link CAMP_YEAR_INTENT_KEY}, in the
 *   transaction that creates it, as `<year>:<final status>` → the year's event id.
 *
 * Provisioned years are completed by {@link completeProvisionedCampYears}, the runner's last step.
 */

import "server-only";

import { dbAdmin, type Tx } from "@playa-os/db";
import {
  completeImportedCampYears,
  type ImportedYearIntent,
  importMemberCampYears,
} from "@playa-os/portal-data/participation/import-camp-years";
import type { ImportedCampYear } from "@playa-os/portal-data/settings/camp-year-lifecycle";

import { loadLookup, recordMappings } from "./migration-id-map";
import type { SourceRow, TargetRow } from "./migration-runner";

export const CAMP_YEAR_INTENT_KEY = "camp_years:import_intent";

const STATUSES: ReadonlySet<string> = new Set(["planning", "active", "finalized"]);

type Status = ImportedCampYear["status"];

const isStatus = (value: unknown): value is Status => typeof value === "string" && STATUSES.has(value);
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const yearOf = (value: unknown): number | null => {
  const year = Number(value);
  return value != null && Number.isInteger(year) ? year : null;
};

/** Source `camp_years` rows as imported years. A row with no valid year or status is reported and dropped. */
export function sourceCampYears(rows: readonly SourceRow[], warnings: string[]): ImportedCampYear[] {
  const years: ImportedCampYear[] = [];
  for (const row of rows) {
    const year = yearOf(row.year);
    if (year === null || !isStatus(row.status)) {
      warnings.push(
        `A source camp_years row has no valid year or status (${String(row.year)}, ${String(row.status)}).`,
      );
      continue;
    }
    years.push({
      year,
      status: row.status,
      startedAt: textOrNull(row.started_at),
      finalizedAt: textOrNull(row.finalized_at),
      rolledFromYear: yearOf(row.rolled_from_year),
      lessonsLearned: textOrNull(row.lessons_learned),
    });
  }
  return years;
}

/** The provisioned years an earlier run recorded, from `<year>:<status>` keys. */
export function parseIntents(recorded: ReadonlyMap<string, string>): Map<number, ImportedYearIntent> {
  const intents = new Map<number, ImportedYearIntent>();
  for (const key of recorded.keys()) {
    const [yearText, status] = key.split(":");
    const year = yearOf(yearText);
    if (year === null || !isStatus(status)) throw new Error(`Unreadable camp year import record "${key}"`);
    if (intents.has(year)) throw new Error(`Camp year ${year} has more than one import record`);
    intents.set(year, { status });
  }
  return intents;
}

/** A built target row as the participation import's input; the runner already remapped user_id. */
function memberYearRow(sourceUuid: string, row: TargetRow) {
  const year = yearOf(row.year);
  if (typeof row.user_id !== "string" || year === null)
    throw new Error("Camp year rows require a mapped member and an integer year");
  return { sourceUuid, profileId: row.user_id, year, values: row };
}

export async function writeImportedCampYearRows(
  orgId: string,
  rows: readonly { sourceUuid: string; row: TargetRow }[],
  mapKey: string,
  readSource: (table: string) => Promise<SourceRow[]>,
): Promise<{ insertedIds: string[]; refused: number; warnings: string[] }> {
  const warnings: string[] = [];
  const sourceYears = sourceCampYears(await readSource("camp_years"), warnings);
  const recorded = await dbAdmin.transaction((tx) => loadLookup(tx, orgId, CAMP_YEAR_INTENT_KEY));
  const result = await importMemberCampYears(
    orgId,
    { rows: rows.map(({ sourceUuid, row }) => memberYearRow(sourceUuid, row)), sourceYears },
    {
      intents: parseIntents(recorded),
      recordIntent: (tx: Tx, year, intent, eventId) =>
        recordMappings(tx, orgId, [
          { sourceTable: CAMP_YEAR_INTENT_KEY, sourceUuid: `${year}:${intent.status}`, targetId: eventId },
        ]),
      recordRows: (tx: Tx, entries) =>
        recordMappings(
          tx,
          orgId,
          entries.map((entry) => ({
            sourceTable: mapKey,
            sourceUuid: entry.sourceUuid,
            targetId: entry.participationId,
          })),
        ),
    },
  );
  return { insertedIds: result.participationIds, refused: result.refused, warnings: [...warnings, ...result.warnings] };
}

/**
 * Complete the years this org's imports provisioned, from the durable intent record, so a run after
 * a crash still completes them. With `hold` it completes nothing (see `completeImportedCampYears`).
 */
export async function completeProvisionedCampYears(
  orgId: string,
  hold: string | null,
  readSource: (table: string) => Promise<SourceRow[]>,
): Promise<{ warnings: string[] }> {
  const recorded = await dbAdmin.transaction((tx) => loadLookup(tx, orgId, CAMP_YEAR_INTENT_KEY));
  const intents = parseIntents(recorded);
  if (intents.size === 0) return { warnings: [] };
  const warnings: string[] = [];
  // A held run reads no source: the hold check needs only the intents.
  const sourceYears = hold ? [] : sourceCampYears(await readSource("camp_years"), warnings);
  const completed = await completeImportedCampYears(orgId, { sourceYears, intents }, hold);
  return { warnings: [...warnings, ...completed.warnings] };
}
