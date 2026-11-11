import "server-only";

import {
  annualRows,
  getEventBuildWeekHeadcount,
  getEventDailyHeadcount,
  getEventRvAmperageTotals,
  getEventSapSummary,
  getEventShelterOccupancy,
  getEventStrikeCrewHeadcount,
  getEventTicketGaps,
  getEventTshirtSizeTotals,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  buildWeekHeadcount,
  dailyHeadcount,
  memberCampYears,
  profiles,
  rvAmperageTotals,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
  strikeCrewHeadcount,
  tshirtSizeTotals,
} from "@playa-os/db/schema";
import { countUnsureDateMembers, getEventSapDayTotals } from "@playa-os/portal-data/queries/event-logistics";
import { getShelterOccupancySummaryByType } from "@playa-os/portal-data/queries/shelters";
import { sortBySizeRank } from "@playa-os/portal-data/queries/shirt-size-rank";
import { and, eq, isNull, or, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

export interface DailyHeadcountRow {
  dateValue: string | null;
  totalPresent: number | null;
  projectedPresent: number | null;
  vegans: number | null;
  vegetarians: number | null;
  glutenFree: number | null;
  dairyFree: number | null;
  nutAllergies: number | null;
}

export interface RvAmperageRow {
  amperage: string | null;
  rvCount: number | null;
  totalLengthFt: number | null;
}

export interface TshirtSizeRow {
  size: string | null;
  count: number | null;
}

export interface ShelterRow {
  shelterId: string | null;
  shelterName: string | null;
  shelterType: string | null;
  maxOccupants: number | null;
  ownerName: string | null;
  members: string[] | null;
  occupantCount: number | null;
}

export interface ShelterTypeSummary {
  type: string;
  shelterCount: number;
  occupantCount: number;
  shelters: ShelterRow[];
}

/** Everything the logistics dashboard renders, for one rendered scope. */
export interface LogisticsData {
  daily: DailyHeadcountRow[];
  rvAmperage: RvAmperageRow[];
  buildWeek: { count: number; confirmed: number };
  strikeCrewCount: number;
  tshirtSizes: TshirtSizeRow[];
  unsureDateCount: number;
  sap: { allocated: number; assigned: number };
  ticketGapCount: number;
  shelterTypeSummaries: ShelterTypeSummary[];
}

/**
 * Mirror /admin/sap: when day-level allocations exist, the allocated total is the sum of their slots;
 * otherwise fall back to the single total_allocated value.
 */
function sapAllocated(dayCount: number, totalSlots: number, totalAllocated: number): number {
  return dayCount > 0 ? totalSlots : totalAllocated;
}

/** Group per-shelter rows into per-type summary cards with a drill-down (PLA-216), largest type first. */
function groupSheltersByType(rows: ShelterRow[]): ShelterTypeSummary[] {
  const byType = new Map<string, ShelterRow[]>();
  for (const row of rows) {
    const type = row.shelterType ?? "other";
    byType.set(type, [...(byType.get(type) ?? []), row]);
  }
  return [...byType.entries()]
    .map(([type, shelters]) => ({
      type,
      shelterCount: shelters.length,
      occupantCount: shelters.reduce((sum, s) => sum + (s.occupantCount ?? 0), 0),
      shelters,
    }))
    .sort((a, b) => b.shelterCount - a.shelterCount);
}

/**
 * ADR-132 event path: every read is keyed by the selected event. Headcounts count the event's
 * confirmed + attending participations with no role filter (the event views' population), and the
 * ticket gap uses event_ticket_gaps semantics: confirmed participants still needing a ticket.
 */
async function loadEventLogistics(
  orgId: string,
  scope: Extract<RenderableEventScope, { kind: "event" }>,
): Promise<LogisticsData> {
  const eventId = scope.event.id;
  const [daily, rvAmperage, buildWeek, strikeCrew, tshirtSizes, unsureDateCount, sap, sapDays, ticketGaps, shelters] =
    await Promise.all([
      getEventDailyHeadcount(orgId, eventId),
      getEventRvAmperageTotals(orgId, eventId),
      getEventBuildWeekHeadcount(orgId, eventId),
      getEventStrikeCrewHeadcount(orgId, eventId),
      getEventTshirtSizeTotals(orgId, eventId),
      countUnsureDateMembers(orgId, scope),
      getEventSapSummary(orgId, eventId),
      getEventSapDayTotals(orgId, eventId),
      getEventTicketGaps(orgId, eventId),
      getEventShelterOccupancy(orgId, eventId),
    ]);

  return {
    daily,
    rvAmperage,
    buildWeek: { count: buildWeek?.buildWindowCount ?? 0, confirmed: buildWeek?.confirmedBuildCrew ?? 0 },
    strikeCrewCount: strikeCrew?.strikeCrewCount ?? 0,
    // The event view sorts sizes alphabetically ("2XL" first); render them in size order.
    tshirtSizes: sortBySizeRank(tshirtSizes),
    unsureDateCount,
    sap: {
      allocated: sapAllocated(sapDays.dayCount, sapDays.totalSlots, sap?.totalAllocated ?? 0),
      assigned: sap?.assignedCount ?? 0,
    },
    ticketGapCount: ticketGaps.length,
    shelterTypeSummaries: groupSheltersByType(shelters),
  };
}

/**
 * Annual path: the year-keyed tables use scope.year. The legacy headcount views are implicitly keyed
 * to the active camp year; an annual scope for another year is a known limitation (bead .11.2.30).
 */
async function loadAnnualLogistics(orgId: string, scope: RenderableEventScope): Promise<LogisticsData> {
  const year = scope.year;
  const [
    daily,
    rvAmperage,
    buildWeekRows,
    strikeRows,
    tshirtSizes,
    unsureDateCount,
    sapAllocResult,
    sapAssignedResult,
    ticketGapResult,
    sapDayResult,
    shelterTypeSummaries,
  ] = await Promise.all([
    dbAdmin.select().from(dailyHeadcount).where(eq(dailyHeadcount.orgId, orgId)).orderBy(dailyHeadcount.dateValue),
    dbAdmin.select().from(rvAmperageTotals).where(eq(rvAmperageTotals.orgId, orgId)),
    dbAdmin.select().from(buildWeekHeadcount).where(eq(buildWeekHeadcount.orgId, orgId)),
    dbAdmin.select().from(strikeCrewHeadcount).where(eq(strikeCrewHeadcount.orgId, orgId)),
    dbAdmin.select().from(tshirtSizeTotals).where(eq(tshirtSizeTotals.orgId, orgId)),
    countUnsureDateMembers(orgId, scope),
    dbAdmin
      .select({ totalAllocated: sapAllocations.totalAllocated })
      .from(sapAllocations)
      .where(and(eq(sapAllocations.orgId, orgId), annualRows(sapAllocations, year)))
      .limit(1),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(sapAssignments)
      .where(and(eq(sapAssignments.orgId, orgId), annualRows(sapAssignments, year))),
    // Ticket gap: members still needing a ticket (need_ticket OR unset).
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(memberCampYears)
      .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, year),
          or(eq(memberCampYears.ticketStatus, "need_ticket"), isNull(memberCampYears.ticketStatus)),
        ),
      ),
    dbAdmin
      .select({
        dayCount: sql<number>`count(*)::int`,
        totalSlots: sql<number>`coalesce(sum(${sapDayAllocations.slotsAvailable}), 0)::int`,
      })
      .from(sapDayAllocations)
      .where(and(eq(sapDayAllocations.orgId, orgId), annualRows(sapDayAllocations, year))),
    getShelterOccupancySummaryByType(orgId),
  ]);

  const sapDay = sapDayResult[0];
  return {
    daily,
    rvAmperage,
    buildWeek: { count: buildWeekRows[0]?.sapCount ?? 0, confirmed: buildWeekRows[0]?.confirmedBuildWeek ?? 0 },
    strikeCrewCount: strikeRows[0]?.strikeCrewCount ?? 0,
    tshirtSizes,
    unsureDateCount,
    sap: {
      allocated: sapAllocated(sapDay?.dayCount ?? 0, sapDay?.totalSlots ?? 0, sapAllocResult[0]?.totalAllocated ?? 0),
      assigned: sapAssignedResult[0]?.count ?? 0,
    },
    ticketGapCount: ticketGapResult[0]?.count ?? 0,
    shelterTypeSummaries,
  };
}

export async function loadLogisticsData(orgId: string, scope: RenderableEventScope): Promise<LogisticsData> {
  return scope.kind === "event" ? loadEventLogistics(orgId, scope) : loadAnnualLogistics(orgId, scope);
}
