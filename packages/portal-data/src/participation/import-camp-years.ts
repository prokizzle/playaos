/**
 * The platform importer's member camp-year path (playa-0i3qp.11.5.16): each imported
 * `member_camp_years` row becomes the member's event participation for that year, written through
 * `writeParticipation`, which also keeps the annual mirror. The importer never writes
 * `member_camp_years` itself.
 *
 * Per source year, in ascending order so a rolled-over year finds its predecessor:
 * 1. `openImportedCampYear` provisions a missing year as planning with a draft event (admin-only,
 *    ADR-128), or opens the org's own planning or active year as it is. A finalized year, or a year
 *    with no usable event, is refused and its rows are not written.
 * 2. The rows are written in chunks of {@link IMPORT_CHUNK_SIZE}, one transaction each, with their id
 *    mappings in the same transaction.
 * 3. Later, {@link completeImportedCampYears} completes a year the import provisioned to its source
 *    status, which archives a finalized year's event. The caller runs it after every other
 *    event-scoped import, so nothing written after it meets an archived event. A year the org
 *    already had is never completed.
 *
 * The caller's `store` records that the import provisioned a year inside the transaction that
 * creates it, and returns those records on the next run. A rerun after a crash before the completion
 * therefore still completes the year, even with no row left to write.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, campYears } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { SettingsError } from "../settings/admin";
import {
  completeImportedCampYear,
  type ImportedCampYear,
  type ImportedYearRefusal,
  openImportedCampYear,
} from "../settings/camp-year-lifecycle";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";
import {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  createModeFromDecision,
  type ParticipationCreateMode,
  toSnakeCase,
} from "./field-map";
import { type ParticipationPatch, writeParticipation } from "./write";

/** Rows per transaction: bounds lock hold time and the rollback a failed chunk costs. */
export const IMPORT_CHUNK_SIZE = 200;

/** One imported annual row: its source id, its target member and year, and its snake_case values. */
export interface ImportedMemberYearRow {
  sourceUuid: string;
  profileId: string;
  year: number;
  values: Readonly<Record<string, unknown>>;
}

/** A year this import provisioned, and the status it ends in. */
export interface ImportedYearIntent {
  status: ImportedCampYear["status"];
}

export interface ImportedCampYearStore {
  /** Years an earlier run provisioned, by year. */
  intents: ReadonlyMap<number, ImportedYearIntent>;
  /** Record a provisioned year. Runs in the transaction that creates it. */
  recordIntent(tx: Tx, year: number, intent: ImportedYearIntent, eventId: string): Promise<void>;
  /** Record written rows' source → participation ids. Runs in the chunk's transaction. */
  recordRows(tx: Tx, entries: { sourceUuid: string; participationId: string }[]): Promise<void>;
}

export interface ImportCampYearsResult {
  /** Participation ids written this run. */
  participationIds: string[];
  /** Rows not written: their year was refused or the row itself was invalid. */
  refused: number;
  warnings: string[];
}

export async function importMemberCampYears(
  orgId: string,
  input: { rows: readonly ImportedMemberYearRow[]; sourceYears: readonly ImportedCampYear[] },
  store: ImportedCampYearStore,
): Promise<ImportCampYearsResult> {
  const result: ImportCampYearsResult = { participationIds: [], refused: 0, warnings: [] };
  const sourceByYear = new Map(input.sourceYears.map((source) => [source.year, source]));
  const rowsByYear = groupByYear(input.rows);
  const years = [...rowsByYear.keys()].sort((a, b) => a - b);
  for (const year of years) {
    await importYear(orgId, year, rowsByYear.get(year) ?? [], sourceByYear.get(year), store, result);
  }
  return result;
}

async function importYear(
  orgId: string,
  year: number,
  rows: readonly ImportedMemberYearRow[],
  source: ImportedCampYear | undefined,
  store: ImportedCampYearStore,
  result: ImportCampYearsResult,
): Promise<void> {
  if (!source) {
    if (rows.length > 0) refuse(result, rows.length, `${year} has no camp_years row in the source`);
    return;
  }
  const intent = store.intents.get(year);
  // A provisioned year ends in the status recorded when it was provisioned, even if the source changed.
  const target: ImportedCampYear = intent ? { ...source, status: intent.status } : source;
  const opened = await openImportedCampYear(orgId, target, {
    onCreated: (tx, eventId) => store.recordIntent(tx, year, { status: target.status }, eventId),
  });
  if (opened.refusal || !opened.eventId) {
    if (rows.length > 0) refuse(result, rows.length, refusalMessage(year, opened.refusal));
    return;
  }
  const ordered = [...rows].sort((a, b) => a.profileId.localeCompare(b.profileId));
  for (let offset = 0; offset < ordered.length; offset += IMPORT_CHUNK_SIZE) {
    await writeChunk(orgId, opened.eventId, ordered.slice(offset, offset + IMPORT_CHUNK_SIZE), store, result);
  }
}

/**
 * Complete every year the import provisioned (`intents`) to its recorded status, in ascending order.
 * With a `hold` reason it completes nothing; the reason comes back as a warning while some
 * provisioned year is still planning, and a later call completes it. A year already completed is
 * left as it is; one the org changed since is reported and stays.
 */
export async function completeImportedCampYears(
  orgId: string,
  input: { sourceYears: readonly ImportedCampYear[]; intents: ReadonlyMap<number, ImportedYearIntent> },
  hold: string | null,
): Promise<{ warnings: string[] }> {
  const years = [...input.intents.keys()].sort((a, b) => a - b);
  if (years.length === 0) return { warnings: [] };
  if (hold) return { warnings: (await anyAwaitingCompletion(orgId, input.intents)) ? [hold] : [] };
  const result: ImportCampYearsResult = { participationIds: [], refused: 0, warnings: [] };
  const sourceByYear = new Map(input.sourceYears.map((source) => [source.year, source]));
  for (const year of years) {
    const source = sourceByYear.get(year);
    const intent = input.intents.get(year);
    if (!source || !intent) {
      result.warnings.push(`Camp year ${year} stays planning: the source has no camp_years row for it.`);
      continue;
    }
    await completeYear(orgId, { ...source, status: intent.status }, result);
  }
  return { warnings: result.warnings };
}

/** Whether a provisioned year is still planning short of its recorded status. */
async function anyAwaitingCompletion(
  orgId: string,
  intents: ReadonlyMap<number, ImportedYearIntent>,
): Promise<boolean> {
  const rows = await dbAdmin
    .select({ year: campYears.year, status: campYears.status })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), inArray(campYears.year, [...intents.keys()])));
  return rows.some((row) => row.status === "planning" && intents.get(row.year)?.status !== "planning");
}

async function writeChunk(
  orgId: string,
  eventId: string,
  rows: readonly ImportedMemberYearRow[],
  store: ImportedCampYearStore,
  result: ImportCampYearsResult,
): Promise<void> {
  const written = await dbAdmin.transaction(async (tx) => {
    const entries: { sourceUuid: string; participationId: string; profileId: string }[] = [];
    for (const row of rows) {
      const participationId = await writeRow(tx, orgId, eventId, row, result);
      if (participationId) entries.push({ sourceUuid: row.sourceUuid, participationId, profileId: row.profileId });
    }
    // Every member's rows are locked before any shift: the order every participation writer uses.
    for (const entry of entries) await releaseEventShiftSeats(tx, { orgId, eventId, profileId: entry.profileId });
    await store.recordRows(tx, entries);
    return entries;
  });
  result.participationIds.push(...written.map((entry) => entry.participationId));
}

/**
 * A write failure caused by the row's own data: a check (23514) or not-null (23502) violation, or a
 * data exception (class 22). Drizzle hangs the driver's error off `cause`. Anything else (a lock
 * conflict, a lost connection, a 40xxx rollback) is not the row's fault and fails the chunk.
 */
export function rowDataError(err: unknown): { code: string; target: string } | null {
  for (let current: unknown = err; current && typeof current === "object"; ) {
    const { code, constraint_name, column_name, cause } = current as Record<string, unknown>;
    if (typeof code === "string" && (code === "23514" || code === "23502" || code.startsWith("22"))) {
      const target = typeof constraint_name === "string" ? constraint_name : column_name;
      return { code, target: typeof target === "string" ? target : "unknown column" };
    }
    current = cause;
  }
  return null;
}

/** A source value the target rejects, caught with a clear message before the write. */
function invalidValue(row: ImportedMemberYearRow): string | null {
  const count = row.values.container_item_count;
  if (typeof count === "number" && count < 0) return `container_item_count ${count} must be zero or more`;
  return null;
}

/** Write one row in a savepoint, so an invalid row is refused without losing the chunk. */
async function writeRow(
  tx: Tx,
  orgId: string,
  eventId: string,
  row: ImportedMemberYearRow,
  result: ImportCampYearsResult,
): Promise<string | null> {
  const invalid = invalidValue(row);
  if (invalid) {
    refuse(result, 1, `${row.year} row ${row.sourceUuid}: ${invalid}`);
    return null;
  }
  try {
    const written = await tx.transaction(async (savepoint) =>
      writeParticipation(savepoint, { orgId, profileId: row.profileId, scope: { eventId } }, patchOf(row.values), {
        create: await createModeFor(savepoint, orgId, row, eventId),
        deferSeatRelease: true,
        // Every source row is an annual row, so its annual mirror must exist even with no fields.
        ensureAnnualRow: true,
      }),
    );
    return written.event.status === "written" ? written.event.participationId : null;
  } catch (err) {
    if (err instanceof ValidationError) {
      refuse(result, 1, `${row.year} row ${row.sourceUuid}: ${err.message}`);
      return null;
    }
    // The savepoint rolled back, so the chunk's transaction is still usable.
    const data = rowDataError(err);
    if (!data) throw err;
    refuse(result, 1, `${row.year} row ${row.sourceUuid}: rejected by ${data.target} (SQLSTATE ${data.code})`);
    return null;
  }
}

/** The annual values the shared field map carries to the event, by annual field name. */
export function patchOf(values: Readonly<Record<string, unknown>>): ParticipationPatch {
  const patch: Record<string, unknown> = {};
  for (const field of [...ANNUAL_PARTICIPATION_FIELDS, ...ANNUAL_CAMP_DETAILS_FIELDS]) {
    const column = toSnakeCase(field);
    if (column in values) patch[field] = values[column];
  }
  return patch as ParticipationPatch;
}

/**
 * A created participation takes the backfill's status for the member's latest application decision
 * for the year, chosen as the backfill chooses it.
 */
async function createModeFor(
  tx: Tx,
  orgId: string,
  row: ImportedMemberYearRow,
  eventId: string,
): Promise<ParticipationCreateMode> {
  const [latest] = await tx
    .select({ decision: applications.decision })
    .from(applications)
    .where(
      and(
        eq(applications.orgId, orgId),
        eq(applications.userId, row.profileId),
        eq(applications.year, row.year),
        or(isNull(applications.eventId), eq(applications.eventId, eventId)),
      ),
    )
    .orderBy(sql`${applications.decisionMadeAt} DESC NULLS LAST`, desc(applications.createdAt))
    .limit(1);
  return createModeFromDecision(latest?.decision);
}

async function completeYear(orgId: string, target: ImportedCampYear, result: ImportCampYearsResult) {
  try {
    await completeImportedCampYear(orgId, target);
  } catch (err) {
    if (!(err instanceof SettingsError) || err.code !== "conflict") throw err;
    result.warnings.push(`Camp year ${target.year} stays planning: ${err.message}`);
  }
}

function groupByYear(rows: readonly ImportedMemberYearRow[]): Map<number, ImportedMemberYearRow[]> {
  const byYear = new Map<number, ImportedMemberYearRow[]>();
  for (const row of rows) {
    const yearRows = byYear.get(row.year);
    if (yearRows) yearRows.push(row);
    else byYear.set(row.year, [row]);
  }
  return byYear;
}

function refusalMessage(year: number, refusal: ImportedYearRefusal | null): string {
  if (refusal === "year_finalized") return `${year} is finalized in PlayaOS, so its event is read-only`;
  return `${year} has no single event to write to`;
}

function refuse(result: ImportCampYearsResult, count: number, reason: string) {
  result.refused += count;
  result.warnings.push(`${count} camp year row(s) not imported: ${reason}.`);
}
