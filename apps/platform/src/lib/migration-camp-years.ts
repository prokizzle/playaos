/**
 * The importer's `member_camp_years` port (playa-0i3qp.11.5.16): source annual rows become event
 * participation through `importMemberCampYears`, never a direct `member_camp_years` insert.
 *
 * Durable state lives in the org's `migration_id_map`, which outlives any one migration session:
 * - each written row maps its source id to its participation id under the table's own key;
 * - each year the import provisioned is recorded under {@link CAMP_YEAR_INTENT_KEY}, in the
 *   transaction that creates it, as `<year>:<final status>` → the year's event id.
 *
 * Years are opened by {@link provisionCampYearsForImport} (or, when the plan opens none, resolved by
 * {@link resolveCampYearsForImport}), the runner's first step. The importer never completes, publishes
 * or archives a year (playa-0i3qp.11.5.13): an imported year stays planning, and the portal and API
 * refuse to finalize it or archive its event while its intent record stands
 * (`unverifiedImportedYearBlocker`).
 */

import "server-only";

import { dbAdmin, type Tx } from "@playa-os/db";
import {
  type ImportedYearIntent,
  importMemberCampYears,
  provisionImportedCampYears,
} from "@playa-os/portal-data/participation/import-camp-years";
import { campYearEvent } from "@playa-os/portal-data/settings/camp-year-event";
import { CAMP_YEAR_INTENT_KEY } from "@playa-os/portal-data/settings/camp-year-import-intent";
import type { ImportedCampYear } from "@playa-os/portal-data/settings/camp-year-lifecycle";

import { loadLookup, recordMappings } from "./migration-id-map";
import { bindKey } from "./migration-key-binding-write";
import type { SourceRow, TargetRow } from "./migration-runner";
import { refusalOfResolution, type YearRefusal } from "./migration-year-event";

export { CAMP_YEAR_INTENT_KEY };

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

/** The intent record, written in the transaction that creates the year. */
function recordIntent(orgId: string) {
  return (tx: Tx, year: number, intent: ImportedYearIntent, eventId: string) =>
    recordMappings(tx, orgId, [
      { sourceTable: CAMP_YEAR_INTENT_KEY, sourceUuid: `${year}:${intent.status}`, targetId: eventId },
    ]);
}

/** The years an earlier import provisioned, with the status each recorded. */
export const loadIntents = async (orgId: string) =>
  parseIntents(await dbAdmin.transaction((tx) => loadLookup(tx, orgId, CAMP_YEAR_INTENT_KEY)));

/** What the run's first step returns: refused years and their warnings. */
export interface RunYearStates {
  refused: Map<number, YearRefusal>;
  warnings: string[];
}

/**
 * The note every run that touched an imported year ends with: the importer leaves those years
 * planning, and their finalization is an operator step under Org > Import.
 */
export function importedYearsNote(years: Iterable<number>): string | null {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return `Imported camp years stay planning (${sorted.join(", ")}). Finalize each year under Org > Import once every row is in.`;
}

/**
 * Open every source camp year before the year-keyed tables import (playa-0i3qp.11.5.13). Each
 * created year records its intent in the transaction that creates it, so a crash never leaves an
 * imported year without one. Returns the refused years and one warning for each.
 */
export async function provisionCampYearsForImport(
  orgId: string,
  readSource: (table: string) => Promise<SourceRow[]>,
  fence?: (tx: Tx) => Promise<void>,
): Promise<RunYearStates> {
  const warnings: string[] = [];
  const sourceYears = sourceCampYears(await readSource("camp_years"), warnings);
  const intents = await loadIntents(orgId);
  const refused = await provisionImportedCampYears(orgId, sourceYears, {
    intents,
    recordIntent: recordIntent(orgId),
    fence,
  });
  for (const [year, { reason }] of refused)
    warnings.push(`Camp year ${year} was not opened: ${reason}. Its rows are not imported into any table.`);
  const note = importedYearsNote((await loadIntents(orgId)).keys());
  if (note) warnings.push(note);
  return { refused, warnings };
}

/**
 * The first step of a run that opens no camp years (`member_camp_years` disabled): each year an
 * earlier import provisioned is resolved through its camp-year mapping, as every year-keyed table
 * resolves it, and refused when its event cannot take rows.
 */
export async function resolveCampYearsForImport(orgId: string): Promise<RunYearStates> {
  const intents = await loadIntents(orgId);
  const refused = new Map<number, YearRefusal>();
  for (const year of [...intents.keys()].sort((a, b) => a - b)) {
    const refusal = refusalOf(await campYearEvent(dbAdmin, orgId, year));
    if (refusal) refused.set(year, refusal);
  }
  const warnings = [...refused].map(
    ([year, { reason }]) => `Camp year ${year} cannot take rows: ${reason}. Its rows are not imported into any table.`,
  );
  const note = importedYearsNote(intents.keys());
  if (note) warnings.push(note);
  return { refused, warnings };
}

/** Why a provisioned year's rows cannot be written, or null when its event takes them. */
/** An imported year must have its camp-year mapping: a missing one is refused, and fixable. */
function refusalOf(resolution: Awaited<ReturnType<typeof campYearEvent>>): YearRefusal | null {
  if (resolution.status === "missing") return { reason: "its camp-year mapping is missing", closed: false };
  return refusalOfResolution(resolution);
}

export async function writeImportedCampYearRows(
  orgId: string,
  rows: readonly { sourceUuid: string; row: TargetRow }[],
  mapKey: string,
  readSource: (table: string) => Promise<SourceRow[]>,
  fence?: (tx: Tx) => Promise<void>,
): Promise<{ insertedIds: string[]; refused: number; closed: number; warnings: string[] }> {
  const warnings: string[] = [];
  const sourceYears = sourceCampYears(await readSource("camp_years"), warnings);
  const recorded = await dbAdmin.transaction((tx) => loadLookup(tx, orgId, CAMP_YEAR_INTENT_KEY));
  const result = await importMemberCampYears(
    orgId,
    { rows: rows.map(({ sourceUuid, row }) => memberYearRow(sourceUuid, row)), sourceYears },
    {
      intents: parseIntents(recorded),
      recordIntent: recordIntent(orgId),
      fence,
      recordRows: async (tx: Tx, entries) => {
        // The first participations under a custom key bind it, as every other writer does (#2512).
        if (entries.length > 0) await bindKey(tx, orgId, mapKey, "member_camp_years");
        await recordMappings(
          tx,
          orgId,
          entries.map((entry) => ({
            sourceTable: mapKey,
            sourceUuid: entry.sourceUuid,
            targetId: entry.participationId,
          })),
        );
      },
    },
  );
  return {
    insertedIds: result.participationIds,
    refused: result.refused,
    closed: result.closed,
    warnings: [...warnings, ...result.warnings],
  };
}
