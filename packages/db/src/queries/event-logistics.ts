import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "../schema/event-participation";
import {
  applications,
  campParticipationDetails,
  eventDuesSummary,
  eventMemberDuesStatus,
  eventParticipationSummary,
  eventParticipations,
  importantDates,
  menuItems,
  profiles,
  sapDayAllocations,
  shelterAssignments,
  shelters,
  shifts,
} from "../schema/schema";
import type { BuildStrikeReportRow, DashboardMetrics } from "./dashboard";
import {
  getEventBuildWeekHeadcount,
  getEventDailyHeadcount,
  getEventSapSummary,
  getEventStrikeCrewHeadcount,
} from "./event-reports";
import { assembleLogisticsSummary, type LogisticsSummary } from "./logistics";

/*
 * Event-scoped twins of the annual logistics, report and bookkeeping reads (ADR-132).
 * Every query filters by both orgId and eventId, including join conditions, so two events in the
 * same year never share rows. These use dbAdmin and bypass RLS: callers must authorize an org admin
 * (or an org-level API key) and pass an event already resolved inside the organization.
 */

/** Confirmed participants who said they are attending: the event equivalent of an attending camp year. */
const attendingParticipant = (orgId: string, eventId: string) =>
  and(
    eq(eventParticipations.orgId, orgId),
    eq(eventParticipations.eventId, eventId),
    eq(eventParticipations.status, "confirmed"),
    eq(eventParticipations.attendanceResponse, "attending"),
  );

const participationDetailJoin = and(
  eq(campParticipationDetails.participationId, eventParticipations.id),
  eq(campParticipationDetails.orgId, eventParticipations.orgId),
  eq(campParticipationDetails.eventId, eventParticipations.eventId),
);

/** Unsure-date, ticket-gap and vehicle-pass-gap counts for an event's attending participants. */
async function getEventAttendeeGapCounts(orgId: string, eventId: string) {
  const [row] = await dbAdmin
    .select({
      unsureDate: sql<number>`count(*) filter (where ${eventParticipations.arrivalDate} is null or ${eventParticipations.departureDate} is null)::int`,
      ticketGap: sql<number>`count(*) filter (where ${campParticipationDetails.ticketStatus} is null or ${campParticipationDetails.ticketStatus} = 'need_ticket')::int`,
      vehiclePassGap: sql<number>`count(*) filter (where ${campParticipationDetails.vehiclePassStatus} is null or ${campParticipationDetails.vehiclePassStatus} = 'need_pass')::int`,
    })
    .from(eventParticipations)
    .leftJoin(campParticipationDetails, participationDetailJoin)
    .where(attendingParticipant(orgId, eventId));
  return { unsureDate: row?.unsureDate ?? 0, ticketGap: row?.ticketGap ?? 0, vehiclePassGap: row?.vehiclePassGap ?? 0 };
}

/**
 * Logistics dashboard rollup for one event. Unlike the annual rollup, build-week, strike and peak
 * attendance come from the event's own projections, not from the active-year views.
 */
export async function getEventLogisticsSummary(
  orgId: string,
  eventId: string,
  year: number,
): Promise<LogisticsSummary> {
  const [buildWeek, strikeCrew, daily, sap, sapDay, gaps] = await Promise.all([
    getEventBuildWeekHeadcount(orgId, eventId),
    getEventStrikeCrewHeadcount(orgId, eventId),
    getEventDailyHeadcount(orgId, eventId),
    getEventSapSummary(orgId, eventId),
    dbAdmin
      .select({
        dayCount: sql<number>`count(*)::int`,
        totalSlots: sql<number>`coalesce(sum(${sapDayAllocations.slotsAvailable}), 0)::int`,
      })
      .from(sapDayAllocations)
      .where(and(eq(sapDayAllocations.orgId, orgId), eq(sapDayAllocations.eventId, eventId)))
      .then((rows) => rows[0]),
    getEventAttendeeGapCounts(orgId, eventId),
  ]);

  return assembleLogisticsSummary({
    year,
    buildWeek: buildWeek
      ? { sapCount: buildWeek.buildWindowCount, confirmedBuildWeek: buildWeek.confirmedBuildCrew }
      : null,
    strikeCrew: strikeCrew ?? null,
    sapDay,
    sapAlloc: sap ? { totalAllocated: sap.totalAllocated } : null,
    sapAssigned: sap?.assignedCount ?? 0,
    dailyPresent: daily.map((day) => day.totalPresent),
    unsureDate: gaps.unsureDate,
    ticketGap: gaps.ticketGap,
    vehiclePassGap: gaps.vehiclePassGap,
  });
}

/** Attending participants of one event with no arrival or departure date, oldest-first by profile. */
export async function listEventUnsureDateMembers(
  orgId: string,
  eventId: string,
  filters: { limit?: number; offset?: number } = {},
) {
  return dbAdmin
    .select({
      id: eventParticipations.id,
      orgId: eventParticipations.orgId,
      userId: eventParticipations.profileId,
      arrivalDate: eventParticipations.arrivalDate,
      departureDate: eventParticipations.departureDate,
    })
    .from(eventParticipations)
    .where(
      and(
        attendingParticipant(orgId, eventId),
        or(isNull(eventParticipations.arrivalDate), isNull(eventParticipations.departureDate)),
      ),
    )
    .orderBy(asc(eventParticipations.profileId))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);
}

/** Count one row, defaulting to 0. */
const countOf = (rows: { count: number }[]) => rows[0]?.count ?? 0;
const countAll = sql<number>`count(*)::int`;

/**
 * Admin dashboard rollup for one event. Member, admin and open-invite counts are organization-wide,
 * as on the annual path; every other figure reads only the event's rows.
 */
export async function getEventDashboardMetrics(
  orgId: string,
  eventId: string,
  year: number,
  asOf: string,
): Promise<DashboardMetrics> {
  const [
    memberRows,
    adminRows,
    pendingRows,
    duesRows,
    unpaidRows,
    shiftRows,
    shelterRows,
    assignedRows,
    inviteRows,
    participation,
    dateRows,
  ] = await Promise.all([
    dbAdmin
      .select({ count: countAll })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), eq(profiles.role, "member"))),
    dbAdmin
      .select({ count: countAll })
      .from(profiles)
      .where(
        and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), inArray(profiles.role, ["admin", "super_admin"])),
      ),
    dbAdmin
      .select({ count: countAll })
      .from(applications)
      .where(and(eq(applications.orgId, orgId), eq(applications.eventId, eventId), eq(applications.status, "pending"))),
    dbAdmin
      .select({ totalCollected: eventDuesSummary.totalCollected })
      .from(eventDuesSummary)
      .where(and(eq(eventDuesSummary.orgId, orgId), eq(eventDuesSummary.eventId, eventId))),
    dbAdmin
      .select({ count: countAll })
      .from(eventMemberDuesStatus)
      .where(
        and(
          eq(eventMemberDuesStatus.orgId, orgId),
          eq(eventMemberDuesStatus.eventId, eventId),
          // The view holds every participation; only confirmed ones owe dues, as the annual view
          // only holds approved or active members.
          eq(eventMemberDuesStatus.participationStatus, "confirmed"),
          eq(eventMemberDuesStatus.hasPaidBaseDues, false),
        ),
      ),
    dbAdmin
      .select({ count: countAll })
      .from(shifts)
      .where(and(eq(shifts.orgId, orgId), eq(shifts.eventId, eventId), gte(shifts.shiftDate, asOf))),
    dbAdmin
      .select({ count: countAll })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), eq(shelters.eventId, eventId))),
    dbAdmin
      .select({ count: countAll })
      .from(shelterAssignments)
      .innerJoin(
        shelters,
        and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId), eq(shelters.eventId, eventId)),
      )
      .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"))),
    dbAdmin
      .select({ count: countAll })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          isNull(profiles.invitedAt),
          inArray(profiles.status, ["active", "approved", "registered"]),
        ),
      ),
    dbAdmin
      .select({
        confirmedBuildCrew: eventParticipationSummary.confirmedBuildCrew,
        confirmedStrikeCrew: eventParticipationSummary.confirmedStrikeCrew,
      })
      .from(eventParticipationSummary)
      .where(and(eq(eventParticipationSummary.orgId, orgId), eq(eventParticipationSummary.eventId, eventId)))
      .then((rows) => rows[0]),
    dbAdmin
      .select({ title: importantDates.title, date: importantDates.date, endDate: importantDates.endDate })
      .from(importantDates)
      .where(
        and(
          eq(importantDates.orgId, orgId),
          eq(importantDates.eventId, eventId),
          or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
        ),
      )
      .orderBy(asc(importantDates.date)),
  ]);

  const memberCount = countOf(memberRows);
  const adminCount = countOf(adminRows);
  const upcoming = dateRows.filter((row) => (row.endDate ?? row.date) >= asOf);

  return {
    year,
    asOf,
    totalHeadcount: memberCount + adminCount,
    memberCount,
    adminCount,
    pendingApplications: countOf(pendingRows),
    totalCollected: duesRows.reduce((sum, row) => sum + Number(row.totalCollected ?? 0), 0),
    unpaidMembers: countOf(unpaidRows),
    upcomingShifts: countOf(shiftRows),
    availableShelters: Math.max(0, countOf(shelterRows) - countOf(assignedRows)),
    openInvites: countOf(inviteRows),
    confirmedBuildWeek: participation?.confirmedBuildCrew ?? 0,
    strikeCrewCount: participation?.confirmedStrikeCrew ?? 0,
    nextUpCount: upcoming.length,
    nextUpTitle: upcoming[0]?.title ?? null,
  };
}

/**
 * Build/strike availability for one event: crew flags from its confirmed participations, answers from
 * its applications. Declined, cancelled or pending participants are not crew.
 */
export async function getEventBuildStrikeReport(orgId: string, eventId: string): Promise<BuildStrikeReportRow[]> {
  const crewRows = await dbAdmin
    .select({
      userId: eventParticipations.profileId,
      isBuildWeek: campParticipationDetails.isBuildCrew,
      isStrike: campParticipationDetails.isStrikeCrew,
      buildArrivalDate: campParticipationDetails.buildArrivalDate,
      departureDate: eventParticipations.departureDate,
      name: profiles.name,
      email: profiles.email,
    })
    .from(eventParticipations)
    .innerJoin(campParticipationDetails, participationDetailJoin)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.status, "confirmed"),
        or(eq(campParticipationDetails.isBuildCrew, true), eq(campParticipationDetails.isStrikeCrew, true)),
      ),
    )
    .orderBy(asc(profiles.name));

  const userIds = crewRows.map((row) => row.userId);
  if (userIds.length === 0) return [];

  const appRows = await dbAdmin
    .select({
      userId: applications.userId,
      buildArrival: applications.buildArrival,
      buildSkills: applications.buildSkills,
      strikeDeparture: applications.strikeDeparture,
      strikeHelp: applications.strikeHelp,
    })
    .from(applications)
    .where(
      and(eq(applications.orgId, orgId), eq(applications.eventId, eventId), inArray(applications.userId, userIds)),
    );

  const appByUser = new Map(appRows.map((row) => [row.userId, row]));
  return crewRows.map((row) => {
    const app = appByUser.get(row.userId);
    return {
      ...row,
      appBuildArrival: app?.buildArrival ?? null,
      appBuildSkills: app?.buildSkills ?? null,
      appStrikeDeparture: app?.strikeDeparture ?? null,
      appStrikeHelp: app?.strikeHelp ?? null,
    };
  });
}

/**
 * Ops-binder preview counts for one event: its member-visible participations, menu items and
 * shelters. Declined and cancelled participations are left out, as the event export leaves them out.
 */
export async function getEventExportPreviewCounts(orgId: string, eventId: string) {
  const [members, menus, shelterRows] = await Promise.all([
    dbAdmin
      .select({ count: countAll })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, eventId),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      ),
    dbAdmin
      .select({ count: countAll })
      .from(menuItems)
      .where(and(eq(menuItems.orgId, orgId), eq(menuItems.eventId, eventId))),
    dbAdmin
      .select({ count: countAll })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), eq(shelters.eventId, eventId))),
  ]);
  return { memberCount: countOf(members), menuCount: countOf(menus), shelterCount: countOf(shelterRows) };
}
