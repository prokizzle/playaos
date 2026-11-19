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
 *
 * The import never completes a year it provisioned (playa-0i3qp.11.5.13): the year stays planning
 * with its event a draft. The caller's `store` records that the import provisioned the year inside
 * the transaction that creates it (`CAMP_YEAR_INTENT_KEY`), and that record makes the portal and the
 * API refuse to finalize the year or archive its event (`unverifiedImportedYearBlocker`).
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";

import { campYearEvent } from "../settings/camp-year-event";
import { YEAR_EVENT_ARCHIVED } from "../settings/camp-year-event-sync";
import { type ImportedCampYear, type ImportedYearOpen, openImportedCampYear } from "../settings/camp-year-lifecycle";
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
  /** The import lease's write fence: runs first in every transaction this import opens. */
  fence?: (tx: Tx) => Promise<void>;
}

export interface ImportCampYearsResult {
  /** Participation ids written this run. */
  participationIds: string[];
  /** Rows not written: their year was refused or the row itself was invalid. */
  refused: number;
  /**
   * Of `refused`, the rows of a closed year: finalized in PlayaOS or its event archived, so no re-run
   * writes them. Every other refusal (a missing or unresolved mapping, an invalid row, a rejected
   * write) can be fixed.
   */
  closed: number;
  warnings: string[];
}

/** Why a camp year cannot take rows, and whether that can change (`closed`: never). */
export interface CampYearRefusal {
  reason: string;
  closed: boolean;
}

/** An archived event's blocker (`camp_year_event_archived`): its year is read-only, so closed. */
const isArchivedOpen = (opened: ImportedYearOpen): boolean => opened.event?.blocker === YEAR_EVENT_ARCHIVED;

/**
 * A closed year: finalized in PlayaOS, or its event archived. Every other refusal is fixed by the org
 * or the source.
 */
const isClosedRefusal = (opened: ImportedYearOpen): boolean =>
  opened.refusal === "year_finalized" || isArchivedOpen(opened);

export async function importMemberCampYears(
  orgId: string,
  input: { rows: readonly ImportedMemberYearRow[]; sourceYears: readonly ImportedCampYear[] },
  store: ImportedCampYearStore,
): Promise<ImportCampYearsResult> {
  const result: ImportCampYearsResult = { participationIds: [], refused: 0, closed: 0, warnings: [] };
  const sourceByYear = new Map(input.sourceYears.map((source) => [source.year, source]));
  const rowsByYear = groupByYear(input.rows);
  const years = [...rowsByYear.keys()].sort((a, b) => a - b);
  for (const year of years) {
    await importYear(orgId, year, rowsByYear.get(year) ?? [], sourceByYear.get(year), store, result);
  }
  return result;
}

/**
 * Open every source camp year before the import writes any year-keyed row (playa-0i3qp.11.5.13), so
 * a first import's rows find their year's event: planning row, draft event and camp-year mapping,
 * with the intent recorded in the transaction that creates the year. A year an earlier run
 * provisioned re-opens to the status it recorded; one the org already has keeps its own, so a rerun
 * changes nothing. `importMemberCampYears` opens the same years again later, which is a no-op.
 *
 * Returns each refused year with why and whether it is closed, in ascending order; nothing is
 * written for them.
 */
export async function provisionImportedCampYears(
  orgId: string,
  sourceYears: readonly ImportedCampYear[],
  store: Pick<ImportedCampYearStore, "intents" | "recordIntent" | "fence">,
): Promise<Map<number, CampYearRefusal>> {
  const refused = new Map<number, CampYearRefusal>();
  for (const source of [...sourceYears].sort((a, b) => a.year - b.year)) {
    const intent = store.intents.get(source.year);
    const target: ImportedCampYear = intent ? { ...source, status: intent.status } : source;
    const opened = await openImportedCampYear(orgId, target, {
      onCreated: (tx, eventId) => store.recordIntent(tx, source.year, { status: target.status }, eventId),
      fence: store.fence,
    });
    if (opened.refusal || !opened.eventId) {
      refused.set(source.year, { reason: refusalMessage(source.year, opened), closed: isClosedRefusal(opened) });
      continue;
    }
    const unresolved = await unresolvedMapping(orgId, source.year, opened.eventId);
    if (unresolved) refused.set(source.year, unresolved);
  }
  return refused;
}

/**
 * Why a year that opened is still not writable, or null: the open can succeed on an org's own year
 * whose camp-year mapping is unresolved (say, its draft event has no dates), and every year-keyed
 * table resolves its event through that mapping (`campYearEvent`). Its rows are refused and left
 * unmapped, so a run after the mapping is fixed writes them.
 */
async function unresolvedMapping(orgId: string, year: number, eventId: string): Promise<CampYearRefusal | null> {
  const resolution = await campYearEvent(dbAdmin, orgId, year);
  // A mapped event archived after the open is read-only too: the shared year-event decision treats
  // it as closed (`migration-year-event.ts`), so its rows count as closed, not written.
  if (resolution.status === "mapped" && resolution.event.status === "archived")
    return { reason: `${year}'s event is archived and read-only`, closed: true };
  if (resolution.status === "mapped" && resolution.event.id === eventId) return null;
  if (resolution.status === "blocked" && resolution.archived)
    return { reason: `${year}'s event is archived and read-only`, closed: true };
  if (resolution.status === "blocked")
    return { reason: `${year}'s camp-year mapping is unresolved (${resolution.reason})`, closed: false };
  return { reason: `${year}'s camp-year mapping does not name its event`, closed: false };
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
    fence: store.fence,
  });
  if (opened.refusal || !opened.eventId) {
    if (rows.length > 0) refuse(result, rows.length, refusalMessage(year, opened), isClosedRefusal(opened));
    return;
  }
  const unresolved = await unresolvedMapping(orgId, year, opened.eventId);
  if (unresolved) {
    if (rows.length > 0) refuse(result, rows.length, unresolved.reason, unresolved.closed);
    return;
  }
  const ordered = [...rows].sort((a, b) => a.profileId.localeCompare(b.profileId));
  for (let offset = 0; offset < ordered.length; offset += IMPORT_CHUNK_SIZE) {
    await writeChunk(orgId, opened.eventId, ordered.slice(offset, offset + IMPORT_CHUNK_SIZE), store, result);
  }
}

async function writeChunk(
  orgId: string,
  eventId: string,
  rows: readonly ImportedMemberYearRow[],
  store: ImportedCampYearStore,
  result: ImportCampYearsResult,
): Promise<void> {
  const written = await dbAdmin.transaction(async (tx) => {
    await store.fence?.(tx);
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
    if (written.event.status === "written") return written.event.participationId;
    // A created write always writes; a skipped one would leave the row out, so it is refused.
    refuse(result, 1, `${row.year} row ${row.sourceUuid}: not written (${written.event.reason})`);
    return null;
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

function groupByYear(rows: readonly ImportedMemberYearRow[]): Map<number, ImportedMemberYearRow[]> {
  const byYear = new Map<number, ImportedMemberYearRow[]>();
  for (const row of rows) {
    const yearRows = byYear.get(row.year);
    if (yearRows) yearRows.push(row);
    else byYear.set(row.year, [row]);
  }
  return byYear;
}

function refusalMessage(year: number, opened: ImportedYearOpen): string {
  if (opened.refusal === "year_finalized") return `${year} is finalized in PlayaOS, so its event is read-only`;
  if (isArchivedOpen(opened)) return `${year}'s event is archived and read-only`;
  return `${year} has no single event to write to`;
}

function refuse(result: ImportCampYearsResult, count: number, reason: string, closed = false) {
  result.refused += count;
  if (closed) result.closed += count;
  result.warnings.push(`${count} camp year row(s) not imported: ${reason}.`);
}
