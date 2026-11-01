import { and, asc, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { eventDailyHeadcount, eventParticipationSummary, eventShiftCoverageSummary } from "../schema/schema";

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
