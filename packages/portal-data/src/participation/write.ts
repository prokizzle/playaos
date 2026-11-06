/**
 * Shared event-participation writer (ADR-128, ADR-132). Replaces `upsertCampYear` as the one place
 * that writes a member's participation, so annual and event storage cannot disagree.
 *
 * - `{ eventId }` scope writes the event's participation and camp details. When the event is the
 *   year's single legacy-mapped main event it also writes `member_camp_years`: the event first takes
 *   the winning pre-edit annual values, then the annual row takes the event's resulting values.
 * - `{ year }` scope (legacy callers) writes `member_camp_years` as `upsertCampYear` does, then
 *   mirrors onto the year's main event. With no main event, or more than one, it mirrors nothing,
 *   logs, and reports why: it never chooses an event.
 *
 * Callers that need one event resolve it first (`resolveEventScope`) and reject a year that maps to
 * several events with EVENT_REQUIRED before calling this with `{ eventId }`. A legacy `{ year }`
 * write to such a year still succeeds: it writes the annual row and skips the mirror with
 * `ambiguous_main_event`.
 */

import type { Tx } from "@playa-os/db";
import { events, legacyCampYearDetails, memberCampYears } from "@playa-os/db/schema";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { MAX_EVENT_SCOPE_YEAR, MIN_EVENT_SCOPE_YEAR } from "../org/event-scope";
import { upsertCampYear } from "../queries/camp-years";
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
}

export interface WriteParticipationResult {
  /** The annual `member_camp_years` year written, or null when no annual row was written. */
  annualYear: number | null;
  event: EventWriteResult;
}

const ANNUAL_EVENT_FIELDS: readonly AnnualEventField[] = [
  ...ANNUAL_PARTICIPATION_FIELDS,
  ...ANNUAL_CAMP_DETAILS_FIELDS,
];

/** Write a member's participation. Run it inside the caller's transaction. */
export async function writeParticipation(
  tx: Tx,
  target: ParticipationTarget,
  patch: ParticipationPatch,
  options: WriteParticipationOptions,
): Promise<WriteParticipationResult> {
  const present = pickPresent(patch, ANNUAL_EVENT_FIELDS) as ParticipationPatch;
  const { orgId, profileId, scope } = target;
  if ("eventId" in scope) return writeEventScope(tx, { orgId, profileId, eventId: scope.eventId }, present, options);
  return writeYearScope(tx, { orgId, profileId, year: scope.year }, present, options);
}

async function writeYearScope(
  tx: Tx,
  target: { orgId: string; profileId: string; year: number },
  patch: ParticipationPatch,
  options: WriteParticipationOptions,
): Promise<WriteParticipationResult> {
  const { orgId, profileId, year } = target;
  if (!Number.isInteger(year) || year < MIN_EVENT_SCOPE_YEAR || year > MAX_EVENT_SCOPE_YEAR) {
    throw new ValidationError(`year must be an integer from ${MIN_EVENT_SCOPE_YEAR} to ${MAX_EVENT_SCOPE_YEAR}`);
  }
  await lockMemberYear(tx, target);
  const before = await lockAnnualRow(tx, target);
  // An empty write to an existing annual row changes nothing. Upserting it would only bump
  // updated_at, which would let its stale values win over the event on the next write.
  if (Object.keys(patch).length === 0 && before && !options.create) {
    return { annualYear: null, event: { status: "skipped", reason: "no_event_fields" } };
  }
  const { event, snapshot } = await mirrorYearToMainEvent(tx, target, patch, { before, create: options.create });
  // The annual row takes the event's resulting values under the patch, so an untouched stale annual
  // value never gets a fresh updated_at that would let it win over the event on the next write.
  await upsertCampYear(profileId, year, orgId, { ...snapshot, ...patch }, tx);
  return { annualYear: year, event };
}

async function writeEventScope(
  tx: Tx,
  target: { orgId: string; profileId: string; eventId: string },
  patch: ParticipationPatch,
  options: WriteParticipationOptions,
): Promise<WriteParticipationResult> {
  const { orgId, profileId, eventId } = target;
  await assertOrgEvent(tx, orgId, eventId);

  // The member's year is locked before either row, as in the year scope, so the two scopes cannot
  // deadlock on one member even when the annual row does not exist yet.
  const year = await mainEventYear(tx, orgId, eventId);
  if (year !== null) await lockMemberYear(tx, { orgId, profileId, year });
  const before = year === null ? undefined : await lockAnnualRow(tx, { orgId, profileId, year });

  const locked = await lockOrCreateParticipation(tx, target, options.create);
  if (!locked) return { annualYear: null, event: { status: "skipped", reason: "no_participation", eventId } };
  const { row, created } = locked;

  const participationPatch = participationFieldsOf(patch);
  if (!datePairValid(participationPatch, row)) {
    throw new ValidationError("Arrival date must be on or before departure date", {
      arrivalDate: "Must be on or before the departure date",
    });
  }
  const written = { status: "written", eventId, participationId: row.id, created } as const;

  // An empty write to an existing participation changes nothing, so it does not touch the annual row.
  // Nor does creating a participation with no fields when the member has no annual row: any
  // member_camp_years row counts as an attended year, and a bare pending participation is not one.
  const emptyPatch = Object.keys(patch).length === 0;
  if (year === null || (emptyPatch && (!created || before === undefined))) {
    await updateParticipation(tx, orgId, row.id, participationPatch);
    await upsertCampDetails(tx, { orgId, eventId, participationId: row.id }, detailsValuesOf(patch));
    return { annualYear: null, event: written };
  }

  // The year's main event: the annual row takes the event's resulting values, not the raw patch,
  // so its newer updated_at never makes a stale annual value win over the event.
  const ids = { orgId, profileId, eventId, participationId: row.id };
  const snapshot = await writeMainEventAndSnapshot(tx, ids, row, patch, before);
  await upsertCampYear(profileId, year, orgId, snapshot, tx);
  return { annualYear: year, event: written };
}

/** Unknown and other-organization events look the same: 404 (ADR-132). */
async function assertOrgEvent(tx: Tx, orgId: string, eventId: string) {
  const [event] = await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1);
  if (!event) throw new NotFoundError("Event", eventId);
}

/**
 * The legacy year the event is the main event of, or null. An event is the main event only when
 * its mapped year maps to no other event; a shared year has no main event to mirror into.
 */
async function mainEventYear(tx: Tx, orgId: string, eventId: string): Promise<number | null> {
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
