/**
 * A member's own participation values for the profile page, in `member_camp_years` vocabulary
 * (ADR-132, playa-0i3qp.11.2.23).
 *
 * - Event: the member's participation and camp details in that event. For the year's main event
 *   (the single event `legacy_camp_year_details` maps to the rendered year, as `mainEventYear`
 *   decides for the writer), each annual value the mirror would carry on the next save is shown in
 *   place of the event value, using the mirror's own winner rule. Otherwise a value held only on
 *   the annual row would render blank, be sent blank, and overwrite the annual row when the save
 *   mirrors the event back to it.
 * - Annual: the member's `member_camp_years` row for the rendered year.
 *
 * The page renders these; a save re-reads everything under the writer's locks, so these reads
 * take none.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { campParticipationDetails, eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, eq } from "drizzle-orm";

import {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  ANNUAL_TO_CAMP_DETAILS,
  type AnnualEventField,
} from "./field-map";
import {
  type DetailsRow,
  datePairValid,
  legacyDetailsFill,
  legacyParticipationFill,
  type ParticipationFields,
  type ParticipationRow,
  type PreEditYearRow,
} from "./mirror";
import { mainEventYear } from "./write";

type Reader = Tx | typeof dbAdmin;

/** Every mapped field under its annual name; a missing value reads as null. */
export type MemberParticipationFields = Record<AnnualEventField, unknown>;

type ParticipationValues = Pick<
  ParticipationRow,
  "attendanceResponse" | "arrivalDate" | "departureDate" | "fieldsUpdatedAt"
>;

const ANNUAL_EVENT_FIELDS: readonly AnnualEventField[] = [
  ...ANNUAL_PARTICIPATION_FIELDS,
  ...ANNUAL_CAMP_DETAILS_FIELDS,
];

const annualColumns = {
  updatedAt: memberCampYears.updatedAt,
  ...Object.fromEntries(ANNUAL_EVENT_FIELDS.map((field) => [field, memberCampYears[field]])),
};

const detailsColumns = {
  updatedAt: campParticipationDetails.updatedAt,
  ...Object.fromEntries(
    ANNUAL_CAMP_DETAILS_FIELDS.map((field) => {
      const column = ANNUAL_TO_CAMP_DETAILS[field];
      return [column, campParticipationDetails[column]];
    }),
  ),
};

const participationColumns = {
  id: eventParticipations.id,
  status: eventParticipations.status,
  attendanceResponse: eventParticipations.attendanceResponse,
  arrivalDate: eventParticipations.arrivalDate,
  departureDate: eventParticipations.departureDate,
  // ADR-128 carry stamp: moves only when a carried field changes, never on a status update (playa-0i3qp.11.60).
  fieldsUpdatedAt: eventParticipations.fieldsUpdatedAt,
};

async function selectAnnualRow(
  db: Reader,
  ids: { orgId: string; profileId: string; year: number },
): Promise<PreEditYearRow | undefined> {
  const [row] = await db
    .select(annualColumns)
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, ids.orgId),
        eq(memberCampYears.userId, ids.profileId),
        eq(memberCampYears.year, ids.year),
      ),
    )
    .limit(1);
  return row as PreEditYearRow | undefined;
}

/** The member's annual row for `year`, or null when they have none. */
export async function readMemberYearParticipationFields(ids: {
  orgId: string;
  profileId: string;
  year: number;
}): Promise<MemberParticipationFields | null> {
  const row = await selectAnnualRow(dbAdmin, ids);
  if (!row) return null;
  const { updatedAt: _updatedAt, ...fields } = row;
  return Object.fromEntries(
    ANNUAL_EVENT_FIELDS.map((field) => [field, fields[field] ?? null]),
  ) as MemberParticipationFields;
}

export interface EventParticipationReadOptions {
  /**
   * Treat a participation members can't see (declined, cancelled) as absent, as
   * `MEMBER_VISIBLE_PARTICIPATION_STATUSES` and the own-profile writer do. For a member-facing read
   * whose scope check admits the event without a participation (`read_description`). Admin reads
   * leave it off and keep the retained row.
   */
  memberVisibleOnly?: boolean;
}

/**
 * The member's participation in the event, or null when they have none. `year` is the rendered
 * scope's year: the annual fallback applies only when the event is that year's main event.
 */
export async function readMemberEventParticipationFields(
  ids: { orgId: string; eventId: string; profileId: string },
  year: number,
  options: EventParticipationReadOptions = {},
): Promise<MemberParticipationFields | null> {
  return dbAdmin.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Tx;
    const participation = await selectParticipation(tx, ids, options.memberVisibleOnly === true);
    if (!participation) return null;
    const mainYear = await mainEventYear(tx, ids.orgId, ids.eventId);
    const before =
      mainYear !== null && mainYear === year
        ? await selectAnnualRow(tx, { orgId: ids.orgId, profileId: ids.profileId, year })
        : undefined;
    return withCarriedAnnualValues(participation, await selectDetails(tx, ids, participation.id), before);
  });
}

/**
 * The values the event will hold once the writer has carried the annual row onto it, read on the
 * caller's transaction (playa-0i3qp.11.5.3). For the year's main event that is the annual values
 * the mirror carries (all of them when the member has no participation yet); for any other event,
 * its own values. A member with neither reads as an empty record.
 *
 * Call it under the member's profile lock, which every participation writer takes first, so the
 * values cannot change before the caller's write.
 */
export async function readReconciledEventParticipationFields(
  tx: Tx,
  ids: { orgId: string; eventId: string; profileId: string },
): Promise<Partial<MemberParticipationFields>> {
  const mainYear = await mainEventYear(tx, ids.orgId, ids.eventId);
  const before =
    mainYear === null
      ? undefined
      : await selectAnnualRow(tx, { orgId: ids.orgId, profileId: ids.profileId, year: mainYear });
  const participation = await selectParticipation(tx, ids);
  if (!participation) {
    if (!before) return {};
    const { updatedAt: _updatedAt, ...annual } = before;
    return annual as Partial<MemberParticipationFields>;
  }
  return withCarriedAnnualValues(participation, await selectDetails(tx, ids, participation.id), before);
}

async function selectParticipation(
  tx: Tx,
  ids: { orgId: string; eventId: string; profileId: string },
  memberVisibleOnly = false,
) {
  const [participation] = await tx
    .select(participationColumns)
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, ids.orgId),
        eq(eventParticipations.eventId, ids.eventId),
        eq(eventParticipations.profileId, ids.profileId),
      ),
    )
    .limit(1);
  if (!participation) return undefined;
  // One row per (org, event, profile), so checking its status after the read is the same filter.
  const { status, ...values } = participation;
  if (memberVisibleOnly && !(MEMBER_VISIBLE_PARTICIPATION_STATUSES as readonly string[]).includes(status)) {
    return undefined;
  }
  return values;
}

async function selectDetails(
  tx: Tx,
  ids: { orgId: string; eventId: string },
  participationId: string,
): Promise<DetailsRow | undefined> {
  const [details] = await tx
    .select(detailsColumns)
    .from(campParticipationDetails)
    .where(
      and(
        eq(campParticipationDetails.orgId, ids.orgId),
        eq(campParticipationDetails.eventId, ids.eventId),
        eq(campParticipationDetails.participationId, participationId),
      ),
    )
    .limit(1);
  return details as DetailsRow | undefined;
}

/**
 * The event's values with every pre-edit annual value the mirror would carry put over them
 * (`legacyParticipationFill` / `legacyDetailsFill`, the backfill winner rule). Pass `before`
 * only for the year's main event.
 */
export function withCarriedAnnualValues(
  participation: ParticipationValues,
  details: DetailsRow | undefined,
  before: PreEditYearRow | undefined,
): MemberParticipationFields {
  const carriedParticipation: Record<string, unknown> = withoutConflictingDates(
    legacyParticipationFill(before, participation),
    participation,
  );
  const carriedDetails = legacyDetailsFill(before, details);
  const fields: Record<string, unknown> = {};
  for (const field of ANNUAL_PARTICIPATION_FIELDS) {
    fields[field] = field in carriedParticipation ? carriedParticipation[field] : (participation[field] ?? null);
  }
  for (const field of ANNUAL_CAMP_DETAILS_FIELDS) {
    const column = ANNUAL_TO_CAMP_DETAILS[field];
    fields[field] = column in carriedDetails ? carriedDetails[column] : (details?.[column] ?? null);
  }
  return fields as MemberParticipationFields;
}

/**
 * Carried dates the writer would drop. As in the mirror's `guardCarriedDates`, both carried dates
 * go when the pair they make with the event's own dates is inverted, and the event's dates stay.
 */
function withoutConflictingDates(
  carried: ParticipationFields,
  participation: ParticipationValues,
): ParticipationFields {
  if (datePairValid(carried, participation)) return carried;
  const { arrivalDate: _arrival, departureDate: _departure, ...rest } = carried;
  return rest;
}
