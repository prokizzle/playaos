import { and, asc, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import {
  eventDailyHeadcount,
  eventKitchenAllergyAlerts,
  eventKitchenIngredientNeeds,
  eventParticipationSummary,
  eventRvAmperageTotals,
  eventShelterOccupancy,
  eventShelterTypeDistribution,
  eventShiftCoverageSummary,
  eventTshirtSizeTotals,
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
