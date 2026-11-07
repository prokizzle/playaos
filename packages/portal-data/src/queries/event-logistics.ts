import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  events,
  memberCampYears,
  profiles,
  sapDayAllocations,
} from "@playa-os/db/schema";
import { and, asc, eq, gt, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";

/*
 * Event-scoped logistics reads for the admin roster and logistics pages (ADR-132).
 *
 * Every query filters by orgId and eventId, join conditions included, so two events in the same year
 * never share rows. These use dbAdmin and bypass RLS: callers must gate on an org admin (or the
 * operations role) and pass an event already resolved inside the organization.
 *
 * Population: the event headcounts count confirmed + attending participations with no profile-role
 * filter. The old member-based pages counted only the member/admin/super_admin roles, so event totals
 * can differ from the annual ones by design.
 */

/** One build-window participant: build crew, or arriving before the event's own start date. */
export interface EventBuildWeekRosterRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  /** The build arrival answer, else the participation's arrival date. */
  buildArrivalDate: string | null;
}

/** One strike-window participant: strike crew, or departing after the event's own end date. */
export interface EventStrikeCrewRosterRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  departureDate: string | null;
}

/** Per-day vehicle-pass slots configured for one event. */
export interface EventSapDayTotals {
  dayCount: number;
  totalSlots: number;
}

/**
 * Window rules copied from the `event_build_week_headcount` and `event_strike_crew_headcount` views
 * (packages/db/src/schema/views.ts). The roster and the hub count must use the same rule or the
 * list length drifts from the number on the card.
 */
const buildWindow = (): SQL | undefined =>
  or(eq(campParticipationDetails.isBuildCrew, true), lt(eventParticipations.arrivalDate, events.startDate));

const strikeWindow = (): SQL | undefined =>
  or(eq(campParticipationDetails.isStrikeCrew, true), gt(eventParticipations.departureDate, events.endDate));

/*
 * Roster joins: the event's own dates, the camp detail row (left join, as in the views: a participant
 * without one can still be in the window through their travel dates) and the org-scoped profile.
 */
const eventJoin = and(eq(events.id, eventParticipations.eventId), eq(events.orgId, eventParticipations.orgId));

const participationDetailJoin = and(
  eq(campParticipationDetails.participationId, eventParticipations.id),
  eq(campParticipationDetails.orgId, eventParticipations.orgId),
  eq(campParticipationDetails.eventId, eventParticipations.eventId),
);

const profileJoin = (orgId: string): SQL | undefined =>
  and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId));

const attendingParticipant = (orgId: string, eventId: string): SQL | undefined =>
  and(
    eq(eventParticipations.orgId, orgId),
    eq(eventParticipations.eventId, eventId),
    eq(eventParticipations.status, "confirmed"),
    eq(eventParticipations.attendanceResponse, "attending"),
  );

/** Build-week roster for one event, ordered by name. Matches `event_build_week_headcount.build_window_count`. */
export async function listEventBuildWeekRoster(orgId: string, eventId: string): Promise<EventBuildWeekRosterRow[]> {
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      buildArrivalDate: sql<
        string | null
      >`coalesce(${campParticipationDetails.buildArrivalDate}, ${eventParticipations.arrivalDate})`,
    })
    .from(eventParticipations)
    .innerJoin(events, eventJoin)
    .leftJoin(campParticipationDetails, participationDetailJoin)
    .innerJoin(profiles, profileJoin(orgId))
    .where(and(attendingParticipant(orgId, eventId), buildWindow()))
    .orderBy(asc(profiles.name));
}

/** Strike-crew roster for one event, ordered by name. Matches `event_strike_crew_headcount.strike_crew_count`. */
export async function listEventStrikeCrewRoster(orgId: string, eventId: string): Promise<EventStrikeCrewRosterRow[]> {
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      departureDate: eventParticipations.departureDate,
    })
    .from(eventParticipations)
    .innerJoin(events, eventJoin)
    .leftJoin(campParticipationDetails, participationDetailJoin)
    .innerJoin(profiles, profileJoin(orgId))
    .where(and(attendingParticipant(orgId, eventId), strikeWindow()))
    .orderBy(asc(profiles.name));
}

/**
 * Day-level vehicle-pass slots for one event. `event_sap_summary` reads only
 * `sap_allocations.total_allocated`; when a camp uses per-day slots, /admin/sap treats their sum as the
 * allocated total, so the logistics card needs this to match it.
 */
export async function getEventSapDayTotals(orgId: string, eventId: string): Promise<EventSapDayTotals> {
  const [row] = await dbAdmin
    .select({
      dayCount: sql<number>`count(*)::int`,
      totalSlots: sql<number>`coalesce(sum(${sapDayAllocations.slotsAvailable}), 0)::int`,
    })
    .from(sapDayAllocations)
    .where(and(eq(sapDayAllocations.orgId, orgId), eq(sapDayAllocations.eventId, eventId)));
  return { dayCount: row?.dayCount ?? 0, totalSlots: row?.totalSlots ?? 0 };
}

/** One confirmed, attending participant of an event, with the travel and dietary answers headcounts read. */
export interface HeadcountRosterRow {
  id: string;
  name: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
  buildArrivalDate: string | null;
  isBuildCrew: boolean | null;
  isStrikeCrew: boolean | null;
  /** The event answer, else the shared profile answer (the rule in portal-data gates/bulk.ts). */
  dietaryRestrictions: string[] | null;
}

/** The event answer wins; the profile answer is the fallback (the rule in portal-data gates/bulk.ts). */
const dietaryAnswer = sql<
  string[] | null
>`coalesce(${eventParticipations.dietaryRestrictions}, ${profiles.dietaryRestrictions})`;

/**
 * Event headcount roster: confirmed + attending participations of one event, ordered by name. Same
 * population as the `event_daily_headcount` view, so the drill-downs match the hub.
 */
export async function listHeadcountEventRoster(orgId: string, eventId: string): Promise<HeadcountRosterRow[]> {
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      arrivalDate: eventParticipations.arrivalDate,
      departureDate: eventParticipations.departureDate,
      buildArrivalDate: campParticipationDetails.buildArrivalDate,
      isBuildCrew: campParticipationDetails.isBuildCrew,
      isStrikeCrew: campParticipationDetails.isStrikeCrew,
      dietaryRestrictions: dietaryAnswer,
    })
    .from(eventParticipations)
    .innerJoin(profiles, profileJoin(orgId))
    .leftJoin(campParticipationDetails, participationDetailJoin)
    .where(attendingParticipant(orgId, eventId))
    .orderBy(asc(profiles.name));
}

/**
 * One day of attendance for an arbitrary date window. A type alias, not an interface: `execute`
 * requires a row type with an index signature.
 */
export type EventDailyPresenceRow = {
  dateValue: string;
  totalPresent: number;
  vegans: number;
  vegetarians: number;
  glutenFree: number;
};

/**
 * Per-day presence for one event over [from, to] (inclusive ISO dates), one row per day, zeros included.
 *
 * `event_daily_headcount` only spans the event's own dates plus its phases, so a report that looks
 * before the start or after the end (the meals build and strike buckets) reads this instead. A
 * participant is present on a day when both travel dates are set and arrival <= day <= departure,
 * the same rule as the view; dietary counts use the event answer, else the profile answer.
 */
export async function getEventDailyPresence(
  orgId: string,
  eventId: string,
  from: string,
  to: string,
): Promise<EventDailyPresenceRow[]> {
  const rows = await dbAdmin.execute<EventDailyPresenceRow>(sql`
    SELECT
      day.date_value::text AS "dateValue",
      count(${eventParticipations.id})::int AS "totalPresent",
      count(${eventParticipations.id}) FILTER (WHERE 'vegan' = ANY (${dietaryAnswer}))::int AS "vegans",
      count(${eventParticipations.id}) FILTER (WHERE 'vegetarian' = ANY (${dietaryAnswer}))::int AS "vegetarians",
      count(${eventParticipations.id}) FILTER (WHERE 'gluten_free' = ANY (${dietaryAnswer}))::int AS "glutenFree"
    FROM (
      SELECT generate_series(${from}::date, ${to}::date, interval '1 day')::date AS date_value
    ) AS day
    LEFT JOIN ${eventParticipations}
      ON ${eventParticipations.orgId} = ${orgId}
      AND ${eventParticipations.eventId} = ${eventId}
      AND ${eventParticipations.status} = 'confirmed'
      AND ${eventParticipations.attendanceResponse} = 'attending'
      AND ${eventParticipations.arrivalDate} IS NOT NULL
      AND ${eventParticipations.departureDate} IS NOT NULL
      AND ${eventParticipations.arrivalDate} <= day.date_value
      AND ${eventParticipations.departureDate} >= day.date_value
    LEFT JOIN ${profiles}
      ON ${profiles.id} = ${eventParticipations.profileId}
      AND ${profiles.orgId} = ${orgId}
    GROUP BY day.date_value
    ORDER BY day.date_value
  `);
  return [...rows];
}

/** A member who still has no arrival or departure date. Snake-case keys: the nudge emails read this shape. */
export interface UnsureMember {
  id: string;
  email: string | null;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

/** The rendered scope the unsure-dates reads key on. A portal `RenderableEventScope` satisfies it. */
export type UnsureDateScope = { kind: "event"; event: { id: string } } | { kind: "annual"; year: number };

/*
 * One rule for the logistics badge and the unsure-dates list, so the count on the card always equals
 * the list length. Callers gate on the operations role first.
 *
 * Event path (ADR-132): confirmed + attending participations of the selected event with no arrival or
 * departure date, no role filter. Annual path: the year's attending member rows, limited to camp roles.
 */
const unsureEventWhere = (orgId: string, eventId: string): SQL | undefined =>
  and(
    attendingParticipant(orgId, eventId),
    or(isNull(eventParticipations.arrivalDate), isNull(eventParticipations.departureDate)),
  );

const unsureAnnualWhere = (orgId: string, year: number): SQL | undefined =>
  and(
    eq(memberCampYears.orgId, orgId),
    eq(memberCampYears.year, year),
    eq(memberCampYears.attendanceResponse, "attending"),
    inArray(profiles.role, ["member", "admin", "super_admin"]),
    or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
  );

const annualProfileJoin = (orgId: string): SQL | undefined =>
  and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId));

/** Members of the scope who still have no arrival or departure date, ordered by name. */
export async function listUnsureDateMembers(orgId: string, scope: UnsureDateScope): Promise<UnsureMember[]> {
  const rows =
    scope.kind === "event"
      ? await dbAdmin
          .select({
            id: profiles.id,
            email: profiles.email,
            firstName: profiles.firstName,
            name: profiles.name,
            arrivalDate: eventParticipations.arrivalDate,
            departureDate: eventParticipations.departureDate,
          })
          .from(eventParticipations)
          .innerJoin(profiles, profileJoin(orgId))
          .where(unsureEventWhere(orgId, scope.event.id))
          .orderBy(asc(profiles.name))
      : await dbAdmin
          .select({
            id: profiles.id,
            email: profiles.email,
            firstName: profiles.firstName,
            name: profiles.name,
            arrivalDate: memberCampYears.arrivalDate,
            departureDate: memberCampYears.departureDate,
          })
          .from(memberCampYears)
          .innerJoin(profiles, annualProfileJoin(orgId))
          .where(unsureAnnualWhere(orgId, scope.year))
          .orderBy(asc(profiles.name));

  return rows.map((row) => ({
    id: row.id,
    email: row.email ?? null,
    first_name: row.firstName ?? null,
    name: row.name ?? null,
    arrival_date: row.arrivalDate ?? null,
    departure_date: row.departureDate ?? null,
  }));
}

/** The number {@link listUnsureDateMembers} would return, for the logistics badge. */
export async function countUnsureDateMembers(orgId: string, scope: UnsureDateScope): Promise<number> {
  const count = sql<number>`count(*)::int`;
  const [row] =
    scope.kind === "event"
      ? await dbAdmin
          .select({ count })
          .from(eventParticipations)
          .innerJoin(profiles, profileJoin(orgId))
          .where(unsureEventWhere(orgId, scope.event.id))
      : await dbAdmin
          .select({ count })
          .from(memberCampYears)
          .innerJoin(profiles, annualProfileJoin(orgId))
          .where(unsureAnnualWhere(orgId, scope.year));
  return row?.count ?? 0;
}
