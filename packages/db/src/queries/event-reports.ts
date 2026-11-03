import { and, asc, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import {
  eventBuildWeekHeadcount,
  eventBuildWeekTasksByDay,
  eventDailyHeadcount,
  eventKitchenAllergyAlerts,
  eventKitchenIngredientNeeds,
  eventLiabilityAlerts,
  eventMobRequiredTasks,
  eventOverdueTasks,
  eventParticipationSummary,
  eventRvAmperageTotals,
  eventSapSummary,
  eventShelterOccupancy,
  eventShelterTypeDistribution,
  eventShiftCoverageSummary,
  eventShiftDetails,
  eventShiftEligibilityPool,
  eventShiftGapMembers,
  eventStrikeCrewHeadcount,
  eventTasksByPhase,
  eventTasksByTeam,
  type eventTaskTree,
  eventTicketGaps,
  eventTshirtSizeTotals,
  eventUserPaymentBreakdown,
  eventUserPaymentStatus,
  eventUserShiftEligibility,
} from "../schema/schema";

/** Fetch one event's registration and attendance totals without an active-year default. */
export async function getEventParticipationSummary(orgId: string, eventId: string) {
  const [summary] = await dbAdmin
    .select()
    .from(eventParticipationSummary)
    .where(and(eq(eventParticipationSummary.orgId, orgId), eq(eventParticipationSummary.eventId, eventId)))
    .limit(1);

  return summary;
}

/** Fetch the date-by-date confirmed attendance projection for one org-owned event. */
export async function getEventDailyHeadcount(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventDailyHeadcount)
    .where(and(eq(eventDailyHeadcount.orgId, orgId), eq(eventDailyHeadcount.eventId, eventId)))
    .orderBy(asc(eventDailyHeadcount.dateValue));
}

/** Read arrival and unsigned-document alerts for one authorized event; dbAdmin bypasses RLS. */
export async function getEventLiabilityAlerts(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventLiabilityAlerts)
    .where(and(eq(eventLiabilityAlerts.orgId, orgId), eq(eventLiabilityAlerts.eventId, eventId)))
    .orderBy(asc(eventLiabilityAlerts.arrivalDate), asc(eventLiabilityAlerts.name));
}

/** Fetch one event's shift capacity and waitlist totals without an active-year default. */
/**
 * Reads organizer-only event staffing totals. This uses dbAdmin and bypasses RLS, so server-side callers must first
 * authorize an org admin and pass the selected org/event context.
 */
export async function getEventShiftCoverageSummary(orgId: string, eventId: string) {
  const [summary] = await dbAdmin
    .select()
    .from(eventShiftCoverageSummary)
    .where(and(eq(eventShiftCoverageSummary.orgId, orgId), eq(eventShiftCoverageSummary.eventId, eventId)))
    .limit(1);

  return summary;
}

/** Read the date-ordered shift schedule for one selected event; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventShiftDetails(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventShiftDetails)
    .where(and(eq(eventShiftDetails.orgId, orgId), eq(eventShiftDetails.eventId, eventId)))
    .orderBy(asc(eventShiftDetails.shiftDate), asc(eventShiftDetails.startTime));
}

/**
 * Read event-specific date eligibility for confirmed attendees. dbAdmin bypasses RLS, so the caller
 * must authorize an org admin and supply the selected event, shift, and organization.
 */
export async function getEventShiftEligibilityPool(orgId: string, eventId: string, shiftId: string) {
  return dbAdmin
    .select()
    .from(eventShiftEligibilityPool)
    .where(
      and(
        eq(eventShiftEligibilityPool.orgId, orgId),
        eq(eventShiftEligibilityPool.eventId, eventId),
        eq(eventShiftEligibilityPool.shiftId, shiftId),
      ),
    )
    .orderBy(asc(eventShiftEligibilityPool.profileId));
}

/**
 * Read one user's eligibility including camp build-crew setup shifts for one authorized event. dbAdmin bypasses RLS,
 * so the caller must authorize an org admin and supply the selected event, user, and organization.
 */
export async function getEventUserShiftEligibility(orgId: string, eventId: string, userId: string) {
  return dbAdmin
    .select()
    .from(eventUserShiftEligibility)
    .where(
      and(
        eq(eventUserShiftEligibility.orgId, orgId),
        eq(eventUserShiftEligibility.eventId, eventId),
        eq(eventUserShiftEligibility.userId, userId),
      ),
    )
    .orderBy(asc(eventUserShiftEligibility.shiftDate), asc(eventUserShiftEligibility.shiftId));
}

/** Read confirmed event attendees without an assigned shift; caller must authorize the organizer. */
export async function getEventShiftGapMembers(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventShiftGapMembers)
    .where(and(eq(eventShiftGapMembers.orgId, orgId), eq(eventShiftGapMembers.eventId, eventId)))
    .orderBy(asc(eventShiftGapMembers.name));
}

/**
 * Read event menu quantities using only the selected event's headcount projection.
 * This uses dbAdmin and bypasses RLS, so server-side callers must authorize an org admin.
 */
export async function getEventKitchenIngredientNeeds(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventKitchenIngredientNeeds)
    .where(and(eq(eventKitchenIngredientNeeds.orgId, orgId), eq(eventKitchenIngredientNeeds.eventId, eventId)))
    .orderBy(asc(eventKitchenIngredientNeeds.date), asc(eventKitchenIngredientNeeds.mealType));
}

/**
 * Read shelter capacity and confirmed occupants for one event. This uses dbAdmin and bypasses RLS,
 * so server-side callers must authorize an org admin and pass the selected org/event context.
 */
export async function getEventShelterOccupancy(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventShelterOccupancy)
    .where(and(eq(eventShelterOccupancy.orgId, orgId), eq(eventShelterOccupancy.eventId, eventId)))
    .orderBy(asc(eventShelterOccupancy.shelterName));
}

/**
 * Read RV power totals for an event. This uses dbAdmin and bypasses RLS, so server-side callers must
 * authorize an org admin and pass the selected org/event context.
 */
export async function getEventRvAmperageTotals(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventRvAmperageTotals)
    .where(and(eq(eventRvAmperageTotals.orgId, orgId), eq(eventRvAmperageTotals.eventId, eventId)))
    .orderBy(asc(eventRvAmperageTotals.amperage));
}

/**
 * Read shelter type and confirmed occupant totals for an event. This uses dbAdmin and bypasses RLS,
 * so server-side callers must authorize an org admin and pass the selected org/event context.
 */
export async function getEventShelterTypeDistribution(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventShelterTypeDistribution)
    .where(and(eq(eventShelterTypeDistribution.orgId, orgId), eq(eventShelterTypeDistribution.eventId, eventId)))
    .orderBy(asc(eventShelterTypeDistribution.shelterType));
}

/**
 * Read attendee dietary and EpiPen alerts for an event. This exposes health information through dbAdmin, so
 * server-side callers must authorize an org admin and pass the selected org/event context.
 */
export async function getEventKitchenAllergyAlerts(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventKitchenAllergyAlerts)
    .where(and(eq(eventKitchenAllergyAlerts.orgId, orgId), eq(eventKitchenAllergyAlerts.eventId, eventId)))
    .orderBy(asc(eventKitchenAllergyAlerts.date));
}

/**
 * Read shirt-size totals for an event. This uses dbAdmin and bypasses RLS, so server-side callers must
 * authorize an org admin and pass the selected org/event context.
 */
export async function getEventTshirtSizeTotals(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventTshirtSizeTotals)
    .where(and(eq(eventTshirtSizeTotals.orgId, orgId), eq(eventTshirtSizeTotals.eventId, eventId)))
    .orderBy(asc(eventTshirtSizeTotals.size));
}

/** Read one event's organizer task board; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventBuildWeekTasksByDay(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventBuildWeekTasksByDay)
    .where(and(eq(eventBuildWeekTasksByDay.orgId, orgId), eq(eventBuildWeekTasksByDay.eventId, eventId)))
    .orderBy(asc(eventBuildWeekTasksByDay.dueDate), asc(eventBuildWeekTasksByDay.sortOrder));
}

/** Read one event's organizer coordination needs; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventMobRequiredTasks(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventMobRequiredTasks)
    .where(and(eq(eventMobRequiredTasks.orgId, orgId), eq(eventMobRequiredTasks.eventId, eventId)))
    .orderBy(asc(eventMobRequiredTasks.dueDate), asc(eventMobRequiredTasks.id));
}

/** Read overdue work for one authorized event; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventOverdueTasks(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventOverdueTasks)
    .where(and(eq(eventOverdueTasks.orgId, orgId), eq(eventOverdueTasks.eventId, eventId)))
    .orderBy(asc(eventOverdueTasks.dueDate), asc(eventOverdueTasks.id));
}

/** Read one authorized event's task tree; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventTaskTree(orgId: string, eventId: string) {
  const rows = await dbAdmin.execute<typeof eventTaskTree.$inferSelect>(sql`
    SELECT org_id AS "orgId", event_id AS "eventId", id, title, parent_task_id AS "parentTaskId",
      team, phase, status, priority, due_date AS "dueDate", sort_order AS "sortOrder",
      needs_followup AS "needsFollowup", depth, path, parent_title AS "parentTitle",
      child_count::integer AS "childCount", completed_child_count::integer AS "completedChildCount"
    FROM public.get_event_task_tree(${orgId}::uuid, ${eventId}::uuid)
    ORDER BY depth, sort_order
  `);

  return rows.map((row) => ({
    ...row,
    dueDate: row.dueDate === null ? null : String(row.dueDate),
  }));
}

/** Read one authorized event's phase counters; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventTasksByPhase(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventTasksByPhase)
    .where(and(eq(eventTasksByPhase.orgId, orgId), eq(eventTasksByPhase.eventId, eventId)))
    .orderBy(asc(eventTasksByPhase.phase), asc(eventTasksByPhase.status));
}

/** Read one authorized event's team counters; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventTasksByTeam(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventTasksByTeam)
    .where(and(eq(eventTasksByTeam.orgId, orgId), eq(eventTasksByTeam.eventId, eventId)))
    .orderBy(asc(eventTasksByTeam.team));
}

/**
 * Read confirmed participants who still need a ticket for one event. This exposes contact data through dbAdmin, so
 * server-side callers must authorize an org admin and pass the selected org/event context.
 */
export async function getEventTicketGaps(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventTicketGaps)
    .where(and(eq(eventTicketGaps.orgId, orgId), eq(eventTicketGaps.eventId, eventId)))
    .orderBy(asc(eventTicketGaps.name), asc(eventTicketGaps.userId));
}

/**
 * Read per-participant dues owed and paid by type for one event. Finance data is server-only; callers must authorize
 * an org admin because dbAdmin bypasses RLS.
 */
export async function getEventUserPaymentBreakdown(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventUserPaymentBreakdown)
    .where(and(eq(eventUserPaymentBreakdown.orgId, orgId), eq(eventUserPaymentBreakdown.eventId, eventId)))
    .orderBy(asc(eventUserPaymentBreakdown.name), asc(eventUserPaymentBreakdown.userId));
}

/**
 * Read per-participant balances and payment status for one event. Finance data is server-only; callers must authorize
 * an org admin because dbAdmin bypasses RLS.
 */
export async function getEventUserPaymentStatus(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventUserPaymentStatus)
    .where(and(eq(eventUserPaymentStatus.orgId, orgId), eq(eventUserPaymentStatus.eventId, eventId)))
    .orderBy(asc(eventUserPaymentStatus.name), asc(eventUserPaymentStatus.userId));
}

/** Read one event's vehicle-pass capacity and assignees; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventSapSummary(orgId: string, eventId: string) {
  const [summary] = await dbAdmin
    .select()
    .from(eventSapSummary)
    .where(and(eq(eventSapSummary.orgId, orgId), eq(eventSapSummary.eventId, eventId)))
    .limit(1);

  return summary;
}

/** Read one event's build-window headcount; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventBuildWeekHeadcount(orgId: string, eventId: string) {
  const [headcount] = await dbAdmin
    .select()
    .from(eventBuildWeekHeadcount)
    .where(and(eq(eventBuildWeekHeadcount.orgId, orgId), eq(eventBuildWeekHeadcount.eventId, eventId)))
    .limit(1);

  return headcount;
}

/** Read one event's strike-window headcount; callers must authorize an org admin because dbAdmin bypasses RLS. */
export async function getEventStrikeCrewHeadcount(orgId: string, eventId: string) {
  const [headcount] = await dbAdmin
    .select()
    .from(eventStrikeCrewHeadcount)
    .where(and(eq(eventStrikeCrewHeadcount.orgId, orgId), eq(eventStrikeCrewHeadcount.eventId, eventId)))
    .limit(1);

  return headcount;
}
