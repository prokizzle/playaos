import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberCampYears } from "../schema/camp-years";
import { profiles } from "../schema/profiles";
import { sapAllocations, sapAssignments, sapDayAllocations } from "../schema/sap";
import { buildWeekHeadcount, dailyHeadcount, strikeCrewHeadcount, tshirtSizeTotals } from "../schema/views";
import { annualRows } from "./annual-rows";

export interface LogisticsSummary {
  year: number;
  buildWeekCount: number;
  confirmedBuildWeek: number;
  strikeCrewCount: number;
  sapAllocated: number;
  sapAssigned: number;
  sapRemaining: number;
  peakAttendance: number;
  unsureDateCount: number;
  ticketGapCount: number;
  vehiclePassGapCount: number;
}

const CAMP_ROLES = ["member", "admin", "super_admin"] as const;

type LogisticsSummaryParts = {
  year: number;
  buildWeek: { sapCount?: number | null; confirmedBuildWeek?: number | null } | null;
  strikeCrew: { strikeCrewCount?: number | null } | null;
  sapDay: { dayCount?: number | null; totalSlots?: number | null } | null | undefined;
  sapAlloc: { totalAllocated?: number | null } | null;
  sapAssigned: number;
  dailyPresent: number[];
  unsureDate: number;
  ticketGap: number;
  vehiclePassGap: number;
};

/** Pure rollup math for logistics dashboard metrics (SAP day vs total, peak headcount). */
export function assembleLogisticsSummary(parts: LogisticsSummaryParts): LogisticsSummary {
  const hasDayAllocations = (parts.sapDay?.dayCount ?? 0) > 0;
  const sapAllocated = hasDayAllocations ? (parts.sapDay?.totalSlots ?? 0) : (parts.sapAlloc?.totalAllocated ?? 0);
  const present = parts.dailyPresent;

  return {
    year: parts.year,
    buildWeekCount: parts.buildWeek?.sapCount ?? 0,
    confirmedBuildWeek: parts.buildWeek?.confirmedBuildWeek ?? 0,
    strikeCrewCount: parts.strikeCrew?.strikeCrewCount ?? 0,
    sapAllocated,
    sapAssigned: parts.sapAssigned,
    sapRemaining: Math.max(sapAllocated - parts.sapAssigned, 0),
    peakAttendance: present.length > 0 ? Math.max(...present) : 0,
    unsureDateCount: parts.unsureDate,
    ticketGapCount: parts.ticketGap,
    vehiclePassGapCount: parts.vehiclePassGap,
  };
}

/** Dashboard rollup matching /admin/logistics.
 *  `year` scopes SAP, ticket/vehicle-pass gaps, and unsure-date counts.
 *  Build-week / strike / peak-attendance come from active-year views and ignore `year`. */
export async function getLogisticsSummary(orgId: string, year: number): Promise<LogisticsSummary> {
  const [buildWeek, strikeCrew, dailyRows, sapAlloc, sapAssigned, sapDay, unsureDate, ticketGap, vehiclePassGap] =
    await Promise.all([
      dbAdmin
        .select()
        .from(buildWeekHeadcount)
        .where(eq(buildWeekHeadcount.orgId, orgId))
        .then((r) => r[0] ?? null),
      dbAdmin
        .select()
        .from(strikeCrewHeadcount)
        .where(eq(strikeCrewHeadcount.orgId, orgId))
        .then((r) => r[0] ?? null),
      dbAdmin
        .select({ totalPresent: dailyHeadcount.totalPresent })
        .from(dailyHeadcount)
        .where(eq(dailyHeadcount.orgId, orgId)),
      dbAdmin
        .select({ totalAllocated: sapAllocations.totalAllocated })
        .from(sapAllocations)
        .where(and(eq(sapAllocations.orgId, orgId), annualRows(sapAllocations, year)))
        .then((r) => r[0] ?? null),
      dbAdmin
        .select({ value: sql<number>`count(*)::int` })
        .from(sapAssignments)
        .where(and(eq(sapAssignments.orgId, orgId), annualRows(sapAssignments, year)))
        .then((r) => r[0]?.value ?? 0),
      dbAdmin
        .select({
          dayCount: sql<number>`count(*)::int`,
          totalSlots: sql<number>`coalesce(sum(${sapDayAllocations.slotsAvailable}), 0)::int`,
        })
        .from(sapDayAllocations)
        .where(and(eq(sapDayAllocations.orgId, orgId), annualRows(sapDayAllocations, year)))
        .then((r) => r[0]),
      dbAdmin
        .select({ value: sql<number>`count(*)::int` })
        .from(memberCampYears)
        .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(memberCampYears.orgId, orgId),
            eq(memberCampYears.year, year),
            eq(memberCampYears.attendanceResponse, "attending"),
            inArray(profiles.role, CAMP_ROLES),
            or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
          ),
        )
        .then((r) => r[0]?.value ?? 0),
      dbAdmin
        .select({ value: sql<number>`count(*)::int` })
        .from(memberCampYears)
        .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(memberCampYears.orgId, orgId),
            eq(memberCampYears.year, year),
            eq(memberCampYears.attendanceResponse, "attending"),
            inArray(profiles.role, CAMP_ROLES),
            or(eq(memberCampYears.ticketStatus, "need_ticket"), isNull(memberCampYears.ticketStatus)),
          ),
        )
        .then((r) => r[0]?.value ?? 0),
      dbAdmin
        .select({ value: sql<number>`count(*)::int` })
        .from(memberCampYears)
        .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(memberCampYears.orgId, orgId),
            eq(memberCampYears.year, year),
            eq(memberCampYears.attendanceResponse, "attending"),
            inArray(profiles.role, CAMP_ROLES),
            or(eq(memberCampYears.vehiclePassStatus, "need_pass"), isNull(memberCampYears.vehiclePassStatus)),
          ),
        )
        .then((r) => r[0]?.value ?? 0),
    ]);

  return assembleLogisticsSummary({
    year,
    buildWeek,
    strikeCrew,
    sapDay,
    sapAlloc,
    sapAssigned,
    dailyPresent: dailyRows.map((d) => d.totalPresent ?? 0),
    unsureDate,
    ticketGap,
    vehiclePassGap,
  });
}

type HeadcountFilters = {
  limit?: number;
  offset?: number;
};

/** Daily headcount for the org's active camp year (view is active-year keyed). */
export async function listDailyHeadcount(orgId: string, filters: HeadcountFilters = {}) {
  return dbAdmin
    .select({
      orgId: dailyHeadcount.orgId,
      dateValue: dailyHeadcount.dateValue,
      totalPresent: dailyHeadcount.totalPresent,
      vegans: dailyHeadcount.vegans,
      vegetarians: dailyHeadcount.vegetarians,
      glutenFree: dailyHeadcount.glutenFree,
      dairyFree: dailyHeadcount.dairyFree,
      nutAllergies: dailyHeadcount.nutAllergies,
      otherRestrictions: dailyHeadcount.otherRestrictions,
      unknownDates: dailyHeadcount.unknownDates,
      projectedPresent: dailyHeadcount.projectedPresent,
    })
    .from(dailyHeadcount)
    .where(eq(dailyHeadcount.orgId, orgId))
    .orderBy(dailyHeadcount.dateValue)
    .limit(filters.limit ?? 1000)
    .offset(filters.offset ?? 0);
}

type UnsureDateFilters = {
  /**
   * The camp year (required, playa-0i3qp.11.100): `member_camp_years` has no event_id, so callers
   * resolve the request scope first and read an event's participants with the event reader.
   */
  year: number;
  limit?: number;
  offset?: number;
};

/** Attending camp members missing arrival or departure, scoped to org. */
export async function listUnsureDateMembers(orgId: string, filters: UnsureDateFilters) {
  return dbAdmin
    .select({
      id: memberCampYears.id,
      orgId: memberCampYears.orgId,
      userId: memberCampYears.userId,
      year: memberCampYears.year,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.attendanceResponse, "attending"),
        inArray(profiles.role, CAMP_ROLES),
        or(isNull(memberCampYears.arrivalDate), isNull(memberCampYears.departureDate)),
        eq(memberCampYears.year, filters.year),
      ),
    )
    .orderBy(memberCampYears.year, memberCampYears.userId)
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);
}

/** T-shirt size totals for the org's active camp year (PLA-1342). */
export async function getTshirtSizeTotals(orgId: string) {
  return dbAdmin.select().from(tshirtSizeTotals).where(eq(tshirtSizeTotals.orgId, orgId));
}
