/**
 * Shared event-participation writer (ADR-128, ADR-132): the one place that writes a member's
 * participation, and the only module that writes `member_camp_years`. Event participation is the
 * authority; the annual row is a temporary derived mirror (`writeAnnualMirror`), so annual and
 * event storage cannot disagree.
 *
 * - `{ eventId }` scope writes the event's participation and camp details. When the event is the
 *   year's single legacy-mapped main event it also writes `member_camp_years`: the event first takes
 *   the winning pre-edit annual values, then the annual row takes the event's resulting values.
 * - `{ year }` scope (legacy callers) writes the year's main event first, then refreshes
 *   `member_camp_years` from the event's resulting values. With no main event, or more than one, it
 *   writes only the annual row, logs, and reports why: it never chooses an event.
 *
 * Callers that need one event resolve it first (`resolveEventScope`) and reject a year that maps to
 * several events with EVENT_REQUIRED before calling this with `{ eventId }`. A legacy `{ year }`
 * write to such a year still succeeds: it writes the annual row and skips the mirror with
 * `ambiguous_main_event`.
 */

import { flagLegacyMirrorWrite, type Tx } from "@playa-os/db";
import { legacyCampYearDetails, memberCampYears, profiles } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, lte } from "drizzle-orm";

import { MAX_EVENT_SCOPE_YEAR, MIN_EVENT_SCOPE_YEAR } from "../org/event-scope";
import { assertEventWritable } from "../org/event-writable";
import { eventOwnedYears } from "../queries/camp-years";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";
import { assertParticipationDates, datesInOrder } from "./dates";
import {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  type AnnualEventField,
  type ParticipationCreateMode,
} from "./field-map";
import {
  datePairValid,
  detailsValuesOf,
  type EventWriteResult,
  ensureCampDetails,
  findMainEvents,
  lockMemberYear,
  lockOrCreateParticipation,
  mirrorYearToMainEvent,
  type ParticipationPatch,
  type PreEditYearRow,
  participationFieldsOf,
  pickPresent,
  updateParticipation,
  upsertCampDetails,
  writeMainEventAndSnapshot,
} from "./mirror";
import { lockOrgKeyShare } from "./org-lock";
import { readEventParticipationFields } from "./read";

export type { ParticipationCreateMode } from "./field-map";
export type { EventWriteResult, MirrorSkipReason, ParticipationPatch } from "./mirror";

export type ParticipationScope = { eventId: string } | { year: number };

export interface ParticipationTarget {
  orgId: string;
  profileId: string;
  scope: ParticipationScope;
}

export interface WriteParticipationOptions {
  /**
   * Create a missing event participation with this status (`approved` -> confirmed). `false`
   * never creates one: the event side is then skipped with reason `no_participation`.
   */
  create: false | ParticipationCreateMode;
  /**
   * Also return the pre-edit values, in annual field names, read under this writer's locks. An edit
   * log that reads them itself, before or outside those locks, can record values a concurrent writer
   * already replaced.
   */
  capturePreEdit?: boolean;
  /**
   * Skip the seat release here. The caller then calls `releaseEventShiftSeats` itself, after its
   * last write that checks a foreign key (an edit log, a profile update): those take KEY SHARE on
   * organizations and profiles, which must come before the shift locks the release takes.
   */
  deferSeatRelease?: boolean;
  /**
   * Run the main-event reconcile even for an empty patch on an existing participation with an annual
   * row. For a caller about to update the participation row itself (approval's pending → confirmed):
   * that update moves `updated_at` (the `handle_updated_at` trigger), which would make the event's
   * values look newer than a newer annual answer the mirror had not yet carried (ADR-128).
   */
  reconcile?: boolean;
  /**
   * Import only (playa-0i3qp.11.5.16): the source had an annual row for this member and year, so the
   * annual mirror must have one too, even when the write carries no fields. Without it an
   * identity-only source row would leave no attended year behind, since an empty write never
   * creates the annual row. The participation also gets its camp details row, which the
   * canonical-event backfill writes for every annual row. Applies on the event path when the event
   * is its year's main event.
   */
  ensureAnnualRow?: boolean;
}

export interface WriteParticipationResult {
  /** The annual `member_camp_years` year written, or null when no annual row was written. */
  annualYear: number | null;
  event: EventWriteResult;
  /** With `capturePreEdit`: the values this write replaced, under the annual field names. */
  preEdit?: Record<string, unknown>;
}

const ANNUAL_EVENT_FIELDS: readonly AnnualEventField[] = [
  ...ANNUAL_PARTICIPATION_FIELDS,
  ...ANNUAL_CAMP_DETAILS_FIELDS,
];

/**
 * Write a member's participation. Run it inside the caller's transaction.
 *
 * After any written event participation it calls `releaseEventShiftSeats` under the participation
 * row lock taken here, so a write that leaves the member not attending (directly, or through a
 * carried annual value) also gives up their future shifts on that event (playa-0i3qp.5). The seam
 * does nothing while the member still participates.
 */
export async function writeParticipation(
  tx: Tx,
  target: ParticipationTarget,
  patch: ParticipationPatch,
  options: WriteParticipationOptions,
): Promise<WriteParticipationResult> {
  const present = pickPresent(patch, ANNUAL_EVENT_FIELDS) as ParticipationPatch;
  // Before any lock: a noncanonical date would defeat every pair check below (playa-0i3qp.11.2.36).
  assertParticipationDates(present);
  const { orgId, profileId, scope } = target;
  const result =
    "eventId" in scope
      ? await writeEventScope(tx, { orgId, profileId, eventId: scope.eventId }, present, options)
      : await writeYearScope(tx, { orgId, profileId, year: scope.year }, present, options);
  if (result.event.status === "written" && !options.deferSeatRelease) {
    await releaseEventShiftSeats(tx, { orgId, eventId: result.event.eventId, profileId });
  }
  return result;
}

async function writeYearScope(
  tx: Tx,
  target: { orgId: string; profileId: string; year: number },
  patch: ParticipationPatch,
  options: WriteParticipationOptions,
): Promise<WriteParticipationResult> {
  const { orgId, year } = target;
  if (!Number.isInteger(year) || year < MIN_EVENT_SCOPE_YEAR || year > MAX_EVENT_SCOPE_YEAR) {
    throw new ValidationError(`year must be an integer from ${MIN_EVENT_SCOPE_YEAR} to ${MAX_EVENT_SCOPE_YEAR}`);
  }
  // The org first: the annual and participation inserts take it through their foreign keys.
  await lockOrgKeyShare(tx, orgId);
  await lockProfileRow(tx, target);
  await lockMemberYear(tx, target);
  const before = await lockAnnualRow(tx, target);
  const preEdit = options.capturePreEdit ? { preEdit: annualFieldsOf(before) } : {};
  // An empty write to an existing annual row changes nothing. Upserting it would only bump
  // updated_at, which would let its stale values win over the event on the next write.
  if (Object.keys(patch).length === 0 && before && !options.create) {
    return { annualYear: null, event: { status: "skipped", reason: "no_event_fields" }, ...preEdit };
  }
  const { event, snapshot } = await mirrorYearToMainEvent(tx, target, patch, { before, create: options.create });
  // The annual row takes the event's resulting values under the patch, so an untouched stale annual
  // value never gets a fresh updated_at that would let it win over the event on the next write.
  assertAnnualDatePair(patch, { ...annualFieldsOf(before), ...snapshot, ...patch });
  await writeAnnualMirror(tx, target, { ...snapshot, ...patch });
  return { annualYear: year, event, ...preEdit };
}

async function writeEventScope(
  tx: Tx,
  target: { orgId: string; profileId: string; eventId: string },
  patch: ParticipationPatch,
  options: WriteParticipationOptions,
): Promise<WriteParticipationResult> {
  const { orgId, profileId, eventId } = target;
  // The org first, as registration takes it: the annual and participation inserts below take it
  // through their foreign keys, after the event, where an organizer decision holding the org and
  // waiting for the event would close a cycle.
  await lockOrgKeyShare(tx, orgId);
  // The member's year is locked before either row, as in the year scope, so the two scopes cannot
  // deadlock on one member even when the annual row does not exist yet.
  const year = await mainEventYear(tx, orgId, eventId);
  await lockProfileRow(tx, { orgId, profileId });
  if (year !== null) await lockMemberYear(tx, { orgId, profileId, year });
  const before = year === null ? undefined : await lockAnnualRow(tx, { orgId, profileId, year });

  // An unknown or foreign event is NotFoundError; an archived one is EventReadOnlyError. The event
  // stays FOR SHARE until commit, so it cannot be archived mid-write (ADR-132). It is taken after the
  // member's rows and before the participation row, the order registration uses (profile, year,
  // event, participation), so the two cannot deadlock on one member.
  await assertEventWritable(tx, orgId, eventId);

  const locked = await lockOrCreateParticipation(tx, target, options.create);
  if (!locked) return { annualYear: null, event: { status: "skipped", reason: "no_participation", eventId } };
  const { row, created } = locked;
  // Read under the participation row lock, which every event writer takes before its details row.
  const preEdit = options.capturePreEdit ? { preEdit: (await readEventParticipationFields(tx, target)) ?? {} } : {};

  const participationPatch = participationFieldsOf(patch);
  if (!datePairValid(participationPatch, row)) {
    throw new ValidationError(DATE_ORDER_MESSAGE, {
      arrivalDate: "Must be on or before the departure date",
    });
  }
  const written = { status: "written", eventId, participationId: row.id, created } as const;

  // An empty write to an existing participation changes nothing, so it does not touch the annual row.
  // Nor does creating a participation with no fields when the member has no annual row: any
  // member_camp_years row counts as an attended year, and a bare pending participation is not one.
  const emptyPatch = Object.keys(patch).length === 0;
  const forceReconcile = options.reconcile === true && !created && before !== undefined;
  const missingAnnual = options.ensureAnnualRow === true && before === undefined;
  if (year === null || (emptyPatch && !forceReconcile && !missingAnnual && (!created || before === undefined))) {
    await updateParticipation(tx, orgId, row.id, participationPatch);
    await upsertCampDetails(tx, { orgId, eventId, participationId: row.id }, detailsValuesOf(patch));
    return { annualYear: null, event: written, ...preEdit };
  }

  // The year's main event: the annual row takes the event's resulting values, not the raw patch,
  // so its newer updated_at never makes a stale annual value win over the event.
  const ids = { orgId, profileId, eventId, participationId: row.id };
  if (options.ensureAnnualRow) await ensureCampDetails(tx, { orgId, eventId, participationId: row.id });
  const snapshot = await writeMainEventAndSnapshot(tx, ids, row, patch, before);
  await writeAnnualMirror(tx, { orgId, profileId, year }, snapshot);
  return { annualYear: year, event: written, ...preEdit };
}

const DATE_ORDER_MESSAGE = "Arrival date must be on or before departure date";

/**
 * The year scope refuses a date write that would leave the annual row inverted. `resulting` is the
 * row after the upsert: the locked row, then the main event's values, then the patch.
 * `member_camp_years` has no date constraint, so such a pair used to be stored, while the event
 * mirror dropped the dates with a warning (playa-0i3qp.11.2.36). Throwing here rolls the mirror back.
 */
function assertAnnualDatePair(patch: ParticipationPatch, resulting: Record<string, unknown>) {
  if (!("arrivalDate" in patch) && !("departureDate" in patch)) return;
  const arrival = resulting.arrivalDate as string | null | undefined;
  const departure = resulting.departureDate as string | null | undefined;
  if (!datesInOrder(arrival, departure)) {
    throw new ValidationError(DATE_ORDER_MESSAGE, { arrivalDate: "Must be on or before the departure date" });
  }
}

/**
 * The member's profile row, locked FOR UPDATE before the member-year advisory lock and any
 * participation row (playa-0i3qp.39). Every writer takes locks in one order: org (`lockOrgKeyShare`),
 * profiles, `lockMemberYear`, then member_camp_years / event_participations rows
 * (playa-0i3qp.40). A caller that already holds this lock re-takes it as a no-op.
 */
async function lockProfileRow(tx: Tx, target: { orgId: string; profileId: string }) {
  await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, target.orgId), eq(profiles.id, target.profileId)))
    .for("update");
}

/**
 * The legacy year the event is the main event of, or null. An event is the main event only when
 * its mapped year maps to no other event; a shared year has no main event to mirror into.
 */
export async function mainEventYear(tx: Tx, orgId: string, eventId: string): Promise<number | null> {
  const [mapping] = await tx
    .select({ sourceYear: legacyCampYearDetails.sourceYear })
    .from(legacyCampYearDetails)
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.eventId, eventId)))
    .limit(1);
  if (!mapping) return null;
  const mainEvents = await findMainEvents(tx, orgId, mapping.sourceYear);
  return mainEvents.length === 1 && mainEvents[0] === eventId ? mapping.sourceYear : null;
}

const annualColumns = {
  updatedAt: memberCampYears.updatedAt,
  ...Object.fromEntries(ANNUAL_EVENT_FIELDS.map((field) => [field, memberCampYears[field]])),
};

/** The annual row's mapped fields, without its `updatedAt` carry stamp. */
function annualFieldsOf(row: PreEditYearRow | undefined): Record<string, unknown> {
  if (!row) return {};
  const { updatedAt: _updatedAt, ...fields } = row;
  return fields;
}

/** The pre-edit annual row, locked so the carry decisions match what the upsert replaces. */
async function lockAnnualRow(
  tx: Tx,
  target: { orgId: string; profileId: string; year: number },
): Promise<PreEditYearRow | undefined> {
  const [row] = await tx
    .select(annualColumns)
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, target.orgId),
        eq(memberCampYears.userId, target.profileId),
        eq(memberCampYears.year, target.year),
      ),
    )
    .for("update")
    .limit(1);
  return row as PreEditYearRow | undefined;
}

/**
 * Upsert the member's annual row (`member_camp_years`) for one year with `fields`.
 *
 * TEMPORARY derived mirror (playa-0i3qp.11.5.9). Event participation is the authority: a write
 * lands on the year's main event first, then this copy follows for the annual-only readers that
 * remain (`getYearsAttended`, the no-event branches of the shift and directory reads, wafflecamp).
 * Remove it, with the table, when ADR-132's annual-fallback retirement criteria 1-3 hold, the
 * `member_current_year` consumers have moved per `docs/plans/canonical-event-consumer-inventory.tsv`,
 * and the contraction migration (playa-0i3qp.11.5.10) guards the table. This module is the only
 * writer: `src/__tests__/legacy-camp-year-authority.test.ts` fails on any other file.
 *
 * The caller holds the member-year lock. DB unique index:
 * `member_camp_years_user_id_year_org_id_key (user_id, year, org_id)`.
 */
export async function writeAnnualMirror(
  tx: Tx,
  target: { orgId: string; profileId: string; year: number },
  fields: Record<string, unknown>,
): Promise<void> {
  // member_camp_years has no date constraint, and Postgres accepts noncanonical date text.
  assertParticipationDates(fields);
  const updatedAt = new Date().toISOString();
  await flagLegacyMirrorWrite(tx);
  await tx
    .insert(memberCampYears)
    .values({
      userId: target.profileId,
      year: target.year,
      orgId: target.orgId,
      ...fields,
      updatedAt,
    } as typeof memberCampYears.$inferInsert)
    .onConflictDoUpdate({
      target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
      set: { ...fields, updatedAt } as Partial<typeof memberCampYears.$inferInsert>,
    });
}

/**
 * Replace a member's attended-years history up to `throughYear` (playa-0i3qp.11.5.4). The history
 * is annual-only (ADR-132): this writes `member_camp_years` and nothing else. It never creates or
 * mirrors an event participation, so toggling a past year leaves that year's main event untouched.
 *
 * Only real changes are written: a year un-ticked while it read as attended becomes
 * `not_attending`, a newly ticked year becomes `attending`. Rewriting other years would bump their
 * `updatedAt` and let a stale annual answer outrank a newer event-side answer on a later mirror.
 *
 * Locks: the member-year lock on every touched year in ascending order (the lock
 * `writeParticipation` takes before the annual row), then the history rows FOR UPDATE. Run it on the
 * caller's transaction after the org and profile locks.
 */
export async function setAttendedYears(
  tx: Tx,
  target: { orgId: string; profileId: string },
  years: readonly number[],
  throughYear: number,
): Promise<void> {
  const { orgId, profileId } = target;
  // A year an event owns is not history: its attendance is the event participation, edited there.
  // Writing it here would stamp the annual row newer and let the mirror carry it onto the event.
  const owned = await eventOwnedYears(tx, orgId);
  const history = and(
    eq(memberCampYears.orgId, orgId),
    eq(memberCampYears.userId, profileId),
    lte(memberCampYears.year, throughYear),
  );
  const prior = await tx.select({ year: memberCampYears.year }).from(memberCampYears).where(history);
  const touched = [...new Set([...prior.map((row) => row.year), ...years])]
    .filter((year) => !owned.has(year))
    .sort((a, b) => a - b);
  if (touched.length === 0) return;
  for (const year of touched) await lockMemberYear(tx, { orgId, profileId, year });
  const existing = await tx
    .select({ year: memberCampYears.year, attendanceResponse: memberCampYears.attendanceResponse })
    .from(memberCampYears)
    .where(history)
    .for("update");
  const selected = new Set(years.filter((year) => !owned.has(year)));
  const attending = new Set(
    existing.filter((row) => row.attendanceResponse === "attending" && !owned.has(row.year)).map((row) => row.year),
  );
  const removed = [...attending].filter((year) => !selected.has(year));
  for (const year of removed.sort((a, b) => a - b))
    await writeAnnualMirror(tx, { orgId, profileId, year }, { attendanceResponse: "not_attending" });
  for (const year of [...selected].filter((y) => !attending.has(y)).sort((a, b) => a - b))
    await writeAnnualMirror(tx, { orgId, profileId, year }, { attendanceResponse: "attending" });
}
