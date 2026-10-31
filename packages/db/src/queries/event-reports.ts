import { and, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { eventParticipationSummary } from "../schema/schema";

/** Fetch one event's registration and attendance totals without an active-year default. */
export async function getEventParticipationSummary(orgId: string, eventId: string) {
  const [summary] = await dbAdmin
    .select()
    .from(eventParticipationSummary)
    .where(and(eq(eventParticipationSummary.orgId, orgId), eq(eventParticipationSummary.eventId, eventId)))
    .limit(1);

  return summary;
}
