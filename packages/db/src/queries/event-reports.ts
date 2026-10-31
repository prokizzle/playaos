import { and, asc, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { eventDailyHeadcount, eventParticipationSummary } from "../schema/schema";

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
