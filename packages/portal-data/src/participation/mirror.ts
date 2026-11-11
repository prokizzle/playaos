import type { Tx } from "@playa-os/db";
import {
  campParticipationDetails,
  eventParticipations,
  events,
  legacyCampYearDetails,
  type memberCampYears,
} from "@playa-os/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { datesInOrder } from "./dates";
import {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  ANNUAL_TO_CAMP_DETAILS,
  type AnnualCampDetailsField,
  type AnnualEventField,
  type ParticipationCreateMode,
  participationStatusForCreate,
} from "./field-map";

type AnnualInsert = typeof memberCampYears.$inferInsert;
type AttendanceResponse = "attending" | "not_attending" | "undecided";

/** A participation write, in `member_camp_years` vocabulary. Absent or `undefined` keys are not written. */
export type ParticipationPatch = Partial<
  Pick<AnnualInsert, AnnualCampDetailsField | "arrivalDate" | "departureDate">
> & {
  attendanceResponse?: AttendanceResponse | null;
};

/** The member's `member_camp_years` row as it was before the write. Missing fields read as null. */
export type PreEditYearRow = { [K in AnnualEventField]?: unknown } & { updatedAt: string | null };

export type ParticipationFields = Pick<ParticipationPatch, "attendanceResponse" | "arrivalDate" | "departureDate">;
export type DetailsValues = Record<string, unknown>;

export interface ParticipationRow {
  id: string;
  attendanceResponse: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
  fieldsUpdatedAt: string;
}

/**
 * Serializes every participation write for one member's year (ADR-132). Row locks cannot do it:
 * `SELECT ... FOR UPDATE` on a missing annual row locks nothing, so the event and year scopes could
 * each hold the row the other waits for. Take this first, before reading either row.
 */
export async function lockMemberYear(tx: Tx, target: { orgId: string; profileId: string; year: number }) {
  const key = `participation:${target.orgId}:${target.profileId}:${target.year}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

export type MirrorSkipReason =
  | "no_event_fields"
  | "no_main_event"
  | "ambiguous_main_event"
  | "archived_main_event"
  | "no_participation";

/** What happened on the event side of a write. */
export type EventWriteResult =
  | { status: "written"; eventId: string; participationId: string; created: boolean }
  | { status: "skipped"; reason: MirrorSkipReason; eventId?: string };

export interface MirrorTarget {
  orgId: string;
  profileId: string;
  year: number;
}

export interface MirrorResult {
  event: EventWriteResult;
  /**
   * The main event's values after the write, in `member_camp_years` vocabulary, or null when no
   * event was written. The caller writes it to the annual row under its patch, so the annual row's
   * newer `updated_at` never makes an untouched stale annual value win over the event later.
   */
  snapshot: ParticipationPatch | null;
}

export interface MirrorOptions {
  /** Pre-edit annual row; its values are carried under the patch (see `mirrorYearToMainEvent`). */
  before?: PreEditYearRow;
  /** Create the main-event participation when missing, with this status. `false` never creates one. */
  create: false | ParticipationCreateMode;
}

const ATTENDANCE = new Set(["attending", "not_attending", "undecided"]);
const BIKE_FIELDS = new Set<AnnualCampDetailsField>(["wantsBikeRental", "bikeTypePreference"]);

/** Keeps the keys the caller set. A present-but-`undefined` value means "not in the patch", never a clear. */
export function pickPresent<K extends string>(patch: Partial<Record<K, unknown>>, keys: readonly K[]) {
  return Object.fromEntries(keys.filter((key) => patch[key] !== undefined).map((key) => [key, patch[key]])) as Partial<
    Record<K, unknown>
  >;
}

export function participationFieldsOf(patch: ParticipationPatch): ParticipationFields {
  return pickPresent(patch, ANNUAL_PARTICIPATION_FIELDS) as ParticipationFields;
}

/** Details patch keyed by `camp_participation_details` property (`isBuildWeek` -> `isBuildCrew`). */
export function detailsValuesOf(patch: ParticipationPatch): DetailsValues {
  const present = pickPresent(patch, ANNUAL_CAMP_DETAILS_FIELDS);
  return Object.fromEntries(
    Object.entries(present).map(([field, value]) => [ANNUAL_TO_CAMP_DETAILS[field as AnnualCampDetailsField], value]),
  );
}

/** The pair the row would hold after `patch`, compared as calendar days, not text. */
export function datePairValid(
  patch: ParticipationFields,
  row: Pick<ParticipationRow, "arrivalDate" | "departureDate">,
) {
  const arrival = "arrivalDate" in patch ? (patch.arrivalDate ?? null) : row.arrivalDate;
  const departure = "departureDate" in patch ? (patch.departureDate ?? null) : row.departureDate;
  return datesInOrder(arrival, departure);
}

const participationColumns = {
  id: eventParticipations.id,
  attendanceResponse: eventParticipations.attendanceResponse,
  arrivalDate: eventParticipations.arrivalDate,
  departureDate: eventParticipations.departureDate,
  // ADR-128 carry stamp: moves only when a carried field changes, never on a status update (playa-0i3qp.11.60).
  fieldsUpdatedAt: eventParticipations.fieldsUpdatedAt,
};

/**
 * The member's participation in the event, locked so date guards and carry decisions see the
 * values our UPDATE replaces. With a create mode, a missing participation is created first.
 *
 * Precondition: the caller has already refused an archived event and holds the event FOR SHARE in
 * this transaction (ADR-132). `writeEventScope` does it with `assertEventWritable`,
 * `mirrorYearToMainEvent` with `isMainEventArchived`. This helper does not check again;
 * `lock-or-create-participation-callers.test.ts` fails when a new caller appears.
 */
export async function lockOrCreateParticipation(
  tx: Tx,
  ids: { orgId: string; eventId: string; profileId: string },
  create: false | ParticipationCreateMode,
): Promise<{ row: ParticipationRow; created: boolean } | undefined> {
  const existing = await selectParticipation(tx, ids);
  if (existing) return { row: existing, created: false };
  if (!create) return undefined;
  const [inserted] = await tx
    .insert(eventParticipations)
    .values({ ...ids, status: participationStatusForCreate(create) })
    .onConflictDoNothing()
    .returning(participationColumns);
  if (inserted) return { row: inserted, created: true };
  // A concurrent writer created it between our read and insert; use theirs.
  const raced = await selectParticipation(tx, ids);
  return raced ? { row: raced, created: false } : undefined;
}

async function selectParticipation(tx: Tx, ids: { orgId: string; eventId: string; profileId: string }) {
  const [row] = await tx
    .select(participationColumns)
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, ids.orgId),
        eq(eventParticipations.eventId, ids.eventId),
        eq(eventParticipations.profileId, ids.profileId),
      ),
    )
    .for("update")
    .limit(1);
  return row;
}

export async function updateParticipation(tx: Tx, orgId: string, participationId: string, set: ParticipationFields) {
  if (Object.keys(set).length === 0) return;
  // updated_at is set by the moddatetime trigger, so writes use DB time.
  await tx
    .update(eventParticipations)
    .set(set)
    .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, participationId)));
}

export async function upsertCampDetails(
  tx: Tx,
  ids: { orgId: string; eventId: string; participationId: string },
  values: DetailsValues,
) {
  if (Object.keys(values).length === 0) return;
  await tx
    .insert(campParticipationDetails)
    .values({ ...ids, ...values })
    .onConflictDoUpdate({
      target: [
        campParticipationDetails.orgId,
        campParticipationDetails.eventId,
        campParticipationDetails.participationId,
      ],
      set: values,
    });
}

/**
 * Create the participation's camp details row when it has none. The canonical-event backfill writes
 * one for every annual row, so the importer's identity-only rows need one too. It starts as an
 * untouched annual row would copy over: every value null except `shelterWizardDone`, which is NOT
 * NULL on the annual row and defaults to false (as `annualSnapshot` reads a missing row).
 */
export async function ensureCampDetails(tx: Tx, ids: { orgId: string; eventId: string; participationId: string }) {
  await tx
    .insert(campParticipationDetails)
    .values({ ...ids, shelterWizardDone: false })
    .onConflictDoNothing({
      target: [
        campParticipationDetails.orgId,
        campParticipationDetails.eventId,
        campParticipationDetails.participationId,
      ],
    });
}

/** Events `legacy_camp_year_details` maps to the year. At most two are read: two already means ambiguous. */
export async function findMainEvents(tx: Pick<Tx, "select">, orgId: string, year: number): Promise<string[]> {
  const rows = await tx
    .select({ eventId: legacyCampYearDetails.eventId })
    .from(legacyCampYearDetails)
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.sourceYear, year)))
    .limit(2);
  return rows.map((row) => row.eventId);
}

type MirrorWarnReason = "no_main_event" | "ambiguous_main_event" | "archived_main_event";

function warnMirrorSkipped(target: MirrorTarget, reason: MirrorWarnReason, eventId?: string) {
  // biome-ignore lint/suspicious/noConsole: structured Vercel log line
  console.warn(
    JSON.stringify({ event: "participation_mirror_skipped", reason, ...target, ...(eventId && { eventId }) }),
  );
}

/**
 * Whether the main event is archived, read FOR SHARE so it cannot be archived before this write
 * commits (ADR-132). The event comes from `findMainEvents`, so it exists in the org.
 */
async function isMainEventArchived(tx: Tx, orgId: string, eventId: string): Promise<boolean> {
  const [event] = await tx
    .select({ status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .for("share")
    .limit(1);
  return event?.status === "archived";
}

/**
 * Lock the single main event of each year FOR SHARE, in one statement ordered by id, for a writer
 * that mirrors several years in one transaction (playa-0i3qp.11.2.33). Each mirror keeps its
 * event FOR SHARE until commit, and a source-event edit locks two events FOR UPDATE in id order
 * (`lockEventAndSource`), so mirroring in year order could hold B while waiting for A against an
 * edit holding A and waiting for B (40P01). Call it after the member's year and annual locks and
 * before the first mirror; each mirror's own FOR SHARE is then a no-op. A year with no main event,
 * or more than one, is skipped, as the mirror skips it.
 */
export async function lockMainEventsInOrder(tx: Tx, orgId: string, years: Iterable<number>): Promise<void> {
  const eventIds: string[] = [];
  for (const year of new Set(years)) {
    const mainEvents = await findMainEvents(tx, orgId, year);
    if (mainEvents.length === 1 && mainEvents[0]) eventIds.push(mainEvents[0]);
  }
  if (eventIds.length < 2) return;
  await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.orgId, orgId), inArray(events.id, eventIds)))
    .orderBy(asc(events.id))
    .for("share");
}

/**
 * Mirrors an annual write onto the year's main event so event-scoped reads see it.
 *
 * The main event is the one `legacy_camp_year_details` maps to `year`. When the year has no main
 * event or more than one, nothing is mirrored and a structured warn is logged: never choose
 * (ADR-132). Without a create mode, a member with no participation in the main event gets none.
 *
 * Writing bumps both rows' `updated_at`, which would hide older values for the fields the caller
 * did not touch. So both groups (participation: attendance and dates; details) carry the pre-edit
 * annual values the read fallback and backfill would have used: non-null, different, and either
 * filling a gap or newer than the event row. Bike interest moves as one answer, keyed on
 * `wantsBikeRental`. The returned snapshot then reconciles the annual row with the event.
 *
 * Arrival and departure are written only as a pair that satisfies the table's
 * `arrival_date <= departure_date` check, merged with the dates already on the participation.
 * Explicit dates are checked first, against the row's current dates. Carried dates are added only
 * when the pair stays valid, so a stale carried date never blocks an explicit edit. Anything
 * skipped is logged so the annual write still succeeds.
 *
 * An archived main event is read-only: nothing is mirrored, a structured warn is logged, and the
 * result is `archived_main_event`. The annual row is still written.
 */
export async function mirrorYearToMainEvent(
  tx: Tx,
  target: MirrorTarget,
  patch: ParticipationPatch,
  options: MirrorOptions,
): Promise<MirrorResult> {
  const participationPatch = participationFieldsOf(patch);
  const hasFields = Object.keys(participationPatch).length > 0 || Object.keys(detailsValuesOf(patch)).length > 0;
  if (!hasFields && !options.create) return { event: { status: "skipped", reason: "no_event_fields" }, snapshot: null };

  const mainEvents = await findMainEvents(tx, target.orgId, target.year);
  const [eventId] = mainEvents;
  if (mainEvents.length !== 1 || !eventId) {
    const reason = mainEvents.length === 0 ? "no_main_event" : "ambiguous_main_event";
    warnMirrorSkipped(target, reason);
    return { event: { status: "skipped", reason }, snapshot: null };
  }

  const { orgId, profileId } = target;
  // An archived main event is read-only: skip the mirror, keep the annual write (playa-0i3qp.11.2.33).
  if (await isMainEventArchived(tx, orgId, eventId)) {
    warnMirrorSkipped(target, "archived_main_event", eventId);
    return { event: { status: "skipped", reason: "archived_main_event", eventId }, snapshot: null };
  }
  const locked = await lockOrCreateParticipation(tx, { orgId, eventId, profileId }, options.create);
  if (!locked) return { event: { status: "skipped", reason: "no_participation", eventId }, snapshot: null };
  const { row: participation, created } = locked;
  const ids = { orgId, profileId, eventId, participationId: participation.id };

  // An explicit date that conflicts with the row is dropped here, not thrown: the annual write
  // still succeeds and keeps the date, since the caller puts its patch over the snapshot.
  const explicit = guardDates(participationPatch, participation, ids);
  const snapshot = await writeMainEventAndSnapshot(tx, ids, participation, patch, options.before, explicit);
  return { event: { status: "written", eventId, participationId: participation.id, created }, snapshot };
}

/**
 * An event-scope write to the year's single main event (ADR-132). The annual row is then
 * overwritten with the event's resulting values, which bumps its `updated_at`. So, before that,
 * both groups take the pre-edit annual values that win under the backfill rule, as in
 * `mirrorYearToMainEvent`, whether or not the patch touches the group. Otherwise a stale annual
 * value would look newer than the event value it should lose to. `explicit` is the participation
 * patch after the caller's date check (default: the patch, which the event scope checked and would
 * have rejected); carried dates are added only when the pair stays valid.
 *
 * Returns the event's values after the write, in `member_camp_years` vocabulary, so the annual row
 * can match the event column for column.
 */
export async function writeMainEventAndSnapshot(
  tx: Tx,
  ids: SyncIds,
  participation: ParticipationRow,
  patch: ParticipationPatch,
  before: PreEditYearRow | undefined,
  explicit: ParticipationFields = participationFieldsOf(patch),
): Promise<ParticipationPatch> {
  const eventPatch = guardCarriedDates(
    participationFieldsOf(patch),
    explicit,
    legacyParticipationFill(before, participation),
    participation,
    ids,
  );
  await updateParticipation(tx, ids.orgId, participation.id, eventPatch);

  const details = await lockDetails(tx, ids);
  const values = { ...legacyDetailsFill(before, details), ...detailsValuesOf(patch) };
  await upsertCampDetails(tx, { orgId: ids.orgId, eventId: ids.eventId, participationId: ids.participationId }, values);

  const after = await selectParticipation(tx, ids);
  const afterDetails = Object.keys(values).length > 0 ? await lockDetails(tx, ids) : details;
  return annualSnapshot(after ?? { ...participation, ...eventPatch }, afterDetails);
}

/**
 * Event values keyed by the `member_camp_years` property. A missing details row reads as nulls,
 * except `shelterWizardDone`, which is NOT NULL on the annual row and takes its default, false.
 */
function annualSnapshot(
  participation: Pick<ParticipationRow, "attendanceResponse" | "arrivalDate" | "departureDate">,
  details: DetailsRow | undefined,
): ParticipationPatch {
  const snapshot: Record<string, unknown> = {
    attendanceResponse: participation.attendanceResponse ?? null,
    arrivalDate: participation.arrivalDate ?? null,
    departureDate: participation.departureDate ?? null,
  };
  for (const field of ANNUAL_CAMP_DETAILS_FIELDS) {
    const value = details?.[ANNUAL_TO_CAMP_DETAILS[field]] ?? null;
    // The event columns are free text; the annual ones are Postgres `time`. A value `time` would
    // reject goes to the annual row as null instead of failing the whole write.
    snapshot[field] = ANNUAL_TIME_FIELDS.has(field) && !isPgTime(value) ? null : value;
  }
  snapshot.shelterWizardDone ??= false;
  return snapshot as ParticipationPatch;
}

/** Annual columns typed `time`; their `camp_participation_details` counterparts are `text`. */
const ANNUAL_TIME_FIELDS = new Set<AnnualCampDetailsField>([
  "burnerBusArrivalTime",
  "burnerAirArrivalTime",
  "privatePlaneArrivalTime",
  "burnerBusDepartureTime",
  "burnerAirDepartureTime",
  "privatePlaneDepartureTime",
]);
const PG_TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/;

function isPgTime(value: unknown) {
  return value === null || (typeof value === "string" && PG_TIME.test(value));
}

export type DetailsRow = Record<string, unknown> & { updatedAt: string };

const detailsColumns = {
  updatedAt: campParticipationDetails.updatedAt,
  ...Object.fromEntries(
    ANNUAL_CAMP_DETAILS_FIELDS.map((field) => {
      const column = ANNUAL_TO_CAMP_DETAILS[field];
      return [column, campParticipationDetails[column]];
    }),
  ),
};

async function lockDetails(tx: Tx, ids: SyncIds): Promise<DetailsRow | undefined> {
  const [row] = await tx
    .select(detailsColumns)
    .from(campParticipationDetails)
    .where(
      and(
        eq(campParticipationDetails.orgId, ids.orgId),
        eq(campParticipationDetails.eventId, ids.eventId),
        eq(campParticipationDetails.participationId, ids.participationId),
      ),
    )
    // Locked so a member answer cannot land between the carry decision and the upsert. A details
    // row a member inserts after this read found none is not covered (tracked in playa-0i3qp.25).
    .for("update")
    .limit(1);
  return row as DetailsRow | undefined;
}

/** Same rule as the backfill: the annual value fills a gap or is newer than the event row. */
function yearValueWins(
  yearValue: unknown,
  eventValue: unknown,
  yearUpdatedAt: string | null,
  eventUpdatedAt: string | undefined,
) {
  if (yearValue === null || yearValue === undefined || yearValue === eventValue) return false;
  if (eventValue === null || eventValue === undefined) return true;
  return (
    yearUpdatedAt !== null && eventUpdatedAt !== undefined && Date.parse(yearUpdatedAt) > Date.parse(eventUpdatedAt)
  );
}

/**
 * The pre-edit annual participation values the mirror carries onto the main event (exported so the
 * member profile read shows exactly what a save would keep, playa-0i3qp.11.2.23).
 */
export function legacyParticipationFill(
  before: PreEditYearRow | undefined,
  row: Pick<ParticipationRow, "attendanceResponse" | "arrivalDate" | "departureDate" | "fieldsUpdatedAt">,
): ParticipationFields {
  if (!before) return {};
  const fill: ParticipationFields = {};
  const attendance = before.attendanceResponse;
  if (
    typeof attendance === "string" &&
    ATTENDANCE.has(attendance) &&
    yearValueWins(attendance, row.attendanceResponse, before.updatedAt, row.fieldsUpdatedAt)
  ) {
    fill.attendanceResponse = attendance as AttendanceResponse;
  }
  if (yearValueWins(before.arrivalDate, row.arrivalDate, before.updatedAt, row.fieldsUpdatedAt)) {
    fill.arrivalDate = before.arrivalDate as string;
  }
  if (yearValueWins(before.departureDate, row.departureDate, before.updatedAt, row.fieldsUpdatedAt)) {
    fill.departureDate = before.departureDate as string;
  }
  return fill;
}

/** The pre-edit annual details values the mirror carries, keyed by `camp_participation_details` property. */
export function legacyDetailsFill(before: PreEditYearRow | undefined, row: DetailsRow | undefined): DetailsValues {
  if (!before) return {};
  const fill: DetailsValues = legacyBikeFill(before, row);
  for (const field of ANNUAL_CAMP_DETAILS_FIELDS) {
    if (BIKE_FIELDS.has(field)) continue;
    // A negative annual count would fail `camp_participation_details_container_item_count_check`.
    if (field === "containerItemCount" && typeof before[field] === "number" && before[field] < 0) continue;
    // The annual column is NOT NULL DEFAULT false and only ever set to true, so false is "no answer",
    // not a reset: carrying it on a newer annual updated_at would undo a wizard finished on the event.
    if (field === "shelterWizardDone" && before[field] === false) continue;
    const column = ANNUAL_TO_CAMP_DETAILS[field];
    if (yearValueWins(before[field], row?.[column], before.updatedAt, row?.updatedAt)) fill[column] = before[field];
  }
  return fill;
}

/** Bike interest moves as one answer, keyed on `wantsBikeRental`, as in the read fallback. */
function legacyBikeFill(before: PreEditYearRow, row: DetailsRow | undefined): DetailsValues {
  const wants = before.wantsBikeRental;
  if (typeof wants !== "boolean") return {};
  const eventWants = row?.wantsBikeRental ?? null;
  const wins =
    eventWants === null ||
    (before.updatedAt !== null && row !== undefined && Date.parse(before.updatedAt) > Date.parse(row.updatedAt));
  if (!wins) return {};
  const pref = before.bikeTypePreference;
  return { wantsBikeRental: wants, bikeTypePreference: pref === "ebike" || pref === "pedal" ? pref : null };
}

export type SyncIds = { orgId: string; profileId: string; eventId: string; participationId: string };
type DateSkipReason = "explicit_date_conflict" | "carried_date_conflict";

function withoutDates({ arrivalDate: _arrival, departureDate: _departure, ...rest }: ParticipationFields) {
  return rest;
}

function warnDatesSkipped(ids: SyncIds, reason: DateSkipReason) {
  // biome-ignore lint/suspicious/noConsole: structured Vercel log line
  console.warn(JSON.stringify({ event: "event_dates_sync_skipped", reason, ...ids }));
}

/** Drops explicit dates when they would violate `event_participations_dates_check` against the row. */
function guardDates(patch: ParticipationFields, row: ParticipationRow, ids: SyncIds): ParticipationFields {
  if (!("arrivalDate" in patch) && !("departureDate" in patch)) return patch;
  if (datePairValid(patch, row)) return patch;
  warnDatesSkipped(ids, "explicit_date_conflict");
  return withoutDates(patch);
}

/**
 * Adds the carried pre-edit values under the explicit patch. A carried date never replaces a date
 * the caller set (even one the guard dropped), and carried dates are added only if the pair stays valid.
 */
function guardCarriedDates(
  requested: ParticipationFields,
  explicit: ParticipationFields,
  carried: ParticipationFields,
  row: ParticipationRow,
  ids: SyncIds,
): ParticipationFields {
  const { arrivalDate, departureDate, ...carriedRest } = carried;
  const carriedDates: ParticipationFields = {};
  if ("arrivalDate" in carried && !("arrivalDate" in requested)) carriedDates.arrivalDate = arrivalDate;
  if ("departureDate" in carried && !("departureDate" in requested)) carriedDates.departureDate = departureDate;
  const merged = { ...carriedRest, ...explicit, ...carriedDates };
  if (Object.keys(carriedDates).length === 0 || datePairValid(merged, row)) return merged;
  warnDatesSkipped(ids, "carried_date_conflict");
  return { ...carriedRest, ...explicit };
}
