import type { Tx } from "@playa-os/db";
import { campParticipationDetails, eventParticipations, legacyCampYearDetails } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/** Annual fields that also live on the year's main event (ADR-132, playa-0i3qp.24). */
export interface MainEventYearPatch {
  attendanceResponse?: "attending" | "not_attending" | "undecided" | null;
  arrivalDate?: string | null;
  departureDate?: string | null;
  wantsBikeRental?: boolean | null;
  bikeTypePreference?: "ebike" | "pedal" | null;
}

/** The member's `member_camp_years` row as it was before the admin edit. */
export interface PreEditYearRow {
  attendanceResponse: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
  wantsBikeRental: boolean | null;
  bikeTypePreference: string | null;
  updatedAt: string | null;
}

type ParticipationFields = Pick<MainEventYearPatch, "attendanceResponse" | "arrivalDate" | "departureDate">;
type DetailsFields = Pick<MainEventYearPatch, "wantsBikeRental" | "bikeTypePreference">;

interface ParticipationRow {
  id: string;
  attendanceResponse: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
  updatedAt: string;
}

interface DetailsRow {
  wantsBikeRental: boolean | null;
  updatedAt: string;
}

const ATTENDANCE = new Set(["attending", "not_attending", "undecided"]);

/**
 * Mirrors an admin's annual edit onto the year's main event so event-scoped reads see it.
 *
 * The main event is the one `legacy_camp_year_details` maps to `year`. Nothing is written when
 * the year has no main event, more than one, or the member has no participation in it: an admin
 * edit to the annual record never creates an event participation.
 *
 * Writing a field bumps the event row's `updated_at`, which would hide older annual values for the
 * fields the admin did not touch. So a group that is written (participation: attendance and dates;
 * details: bike interest) also carries the pre-edit annual values the read fallback and backfill
 * would have used: non-null, different, and either filling a gap or newer than the event row.
 *
 * Arrival and departure are written only as a pair that satisfies the table's
 * `arrival_date <= departure_date` check, merged with the dates already on the participation.
 * The admin's explicit dates are checked first, against the row's current dates. Carried dates
 * are added only when the pair stays valid, so a stale carried date never blocks an explicit
 * edit. Anything skipped is logged so the annual edit still succeeds.
 */
export async function syncMainEventParticipation(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
  patch: MainEventYearPatch,
  before?: PreEditYearRow,
): Promise<void> {
  const participationPatch = pickPresent<ParticipationFields>(patch, [
    "attendanceResponse",
    "arrivalDate",
    "departureDate",
  ]);
  const detailsPatch = pickPresent<DetailsFields>(patch, ["wantsBikeRental", "bikeTypePreference"]);
  if (Object.keys(participationPatch).length === 0 && Object.keys(detailsPatch).length === 0) return;

  const eventId = await findMainEventId(tx, orgId, year);
  if (!eventId) return;

  const [participation] = await tx
    .select({
      id: eventParticipations.id,
      attendanceResponse: eventParticipations.attendanceResponse,
      arrivalDate: eventParticipations.arrivalDate,
      departureDate: eventParticipations.departureDate,
      updatedAt: eventParticipations.updatedAt,
    })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
      ),
    )
    // Locked so the date guard and the carry decisions see the values our UPDATE will replace.
    .for("update")
    .limit(1);
  if (!participation) return;
  const ids = { orgId, profileId, eventId, participationId: participation.id };

  // updated_at is set by the tables' moddatetime triggers (and defaultNow on insert), so writes use DB time.
  if (Object.keys(participationPatch).length > 0) {
    const eventPatch = guardCarriedDates(
      participationPatch,
      guardDates(participationPatch, participation, ids),
      legacyParticipationFill(before, participation),
      participation,
      ids,
    );
    if (Object.keys(eventPatch).length > 0) {
      await tx
        .update(eventParticipations)
        .set(eventPatch)
        .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, participation.id)));
    }
  }
  if (Object.keys(detailsPatch).length > 0) {
    const [details] = await tx
      .select({
        wantsBikeRental: campParticipationDetails.wantsBikeRental,
        updatedAt: campParticipationDetails.updatedAt,
      })
      .from(campParticipationDetails)
      .where(
        and(
          eq(campParticipationDetails.orgId, orgId),
          eq(campParticipationDetails.eventId, eventId),
          eq(campParticipationDetails.participationId, participation.id),
        ),
      )
      // Locked so a member answer cannot land between the carry decision and the upsert. A details
      // row a member inserts after this read found none is not covered (tracked in playa-0i3qp.25).
      .for("update")
      .limit(1);
    const values = { ...legacyBikeFill(before, details), ...detailsPatch };
    await tx
      .insert(campParticipationDetails)
      .values({ orgId, eventId, participationId: participation.id, ...values })
      .onConflictDoUpdate({
        target: [
          campParticipationDetails.orgId,
          campParticipationDetails.eventId,
          campParticipationDetails.participationId,
        ],
        set: values,
      });
  }
}

async function findMainEventId(tx: Tx, orgId: string, year: number): Promise<string | undefined> {
  const mainEvents = await tx
    .select({ eventId: legacyCampYearDetails.eventId })
    .from(legacyCampYearDetails)
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.sourceYear, year)))
    .limit(2);
  return mainEvents.length === 1 ? mainEvents[0]?.eventId : undefined;
}

/** Keeps the keys the caller set. A present-but-`undefined` value means "not in the patch", never a clear. */
function pickPresent<T extends object>(patch: MainEventYearPatch, keys: (keyof T & keyof MainEventYearPatch)[]): T {
  return Object.fromEntries(keys.filter((key) => patch[key] !== undefined).map((key) => [key, patch[key]])) as T;
}

/** Same rule as the backfill: the annual value fills a gap or is newer than the event row. */
function yearValueWins(yearValue: unknown, eventValue: unknown, yearUpdatedAt: string | null, eventUpdatedAt: string) {
  if (yearValue === null || yearValue === eventValue) return false;
  if (eventValue === null || eventValue === undefined) return true;
  return yearUpdatedAt !== null && Date.parse(yearUpdatedAt) > Date.parse(eventUpdatedAt);
}

function legacyParticipationFill(before: PreEditYearRow | undefined, row: ParticipationRow): ParticipationFields {
  if (!before) return {};
  const fill: ParticipationFields = {};
  if (
    before.attendanceResponse !== null &&
    ATTENDANCE.has(before.attendanceResponse) &&
    yearValueWins(before.attendanceResponse, row.attendanceResponse, before.updatedAt, row.updatedAt)
  ) {
    fill.attendanceResponse = before.attendanceResponse as ParticipationFields["attendanceResponse"];
  }
  if (yearValueWins(before.arrivalDate, row.arrivalDate, before.updatedAt, row.updatedAt)) {
    fill.arrivalDate = before.arrivalDate;
  }
  if (yearValueWins(before.departureDate, row.departureDate, before.updatedAt, row.updatedAt)) {
    fill.departureDate = before.departureDate;
  }
  return fill;
}

/** Bike interest moves as one answer, keyed on `wantsBikeRental`, as in the read fallback. */
function legacyBikeFill(before: PreEditYearRow | undefined, row: DetailsRow | undefined): DetailsFields {
  if (!before || before.wantsBikeRental === null) return {};
  const eventWants = row?.wantsBikeRental ?? null;
  const wins =
    eventWants === null ||
    (before.updatedAt !== null && row !== undefined && Date.parse(before.updatedAt) > Date.parse(row.updatedAt));
  if (!wins) return {};
  const pref = before.bikeTypePreference;
  return {
    wantsBikeRental: before.wantsBikeRental,
    bikeTypePreference: pref === "ebike" || pref === "pedal" ? pref : null,
  };
}

type SyncIds = { orgId: string; profileId: string; eventId: string; participationId: string };
type DateSkipReason = "explicit_date_conflict" | "carried_date_conflict";

/** The pair the row would hold after `patch`. ISO dates compare correctly as strings. */
function datePairValid(patch: ParticipationFields, row: ParticipationRow): boolean {
  const arrival = "arrivalDate" in patch ? (patch.arrivalDate ?? null) : row.arrivalDate;
  const departure = "departureDate" in patch ? (patch.departureDate ?? null) : row.departureDate;
  return arrival === null || departure === null || arrival <= departure;
}

function withoutDates({ arrivalDate: _arrival, departureDate: _departure, ...rest }: ParticipationFields) {
  return rest;
}

function warnDatesSkipped(ids: SyncIds, reason: DateSkipReason) {
  // biome-ignore lint/suspicious/noConsole: structured Vercel log line
  console.warn(JSON.stringify({ event: "event_dates_sync_skipped", reason, ...ids }));
}

/** Drops the admin's explicit dates when they would violate `event_participations_dates_check` against the row. */
function guardDates(patch: ParticipationFields, row: ParticipationRow, ids: SyncIds): ParticipationFields {
  if (!("arrivalDate" in patch) && !("departureDate" in patch)) return patch;
  if (datePairValid(patch, row)) return patch;
  warnDatesSkipped(ids, "explicit_date_conflict");
  return withoutDates(patch);
}

/**
 * Adds the carried pre-edit values under the explicit patch. A carried date never replaces a date
 * the admin set (even one the guard dropped), and carried dates are added only if the pair stays valid.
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
