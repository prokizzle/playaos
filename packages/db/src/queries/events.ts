import { and, asc, eq, inArray } from "drizzle-orm";

import { dbAdmin } from "../client";
import { legacyCampYearDetails } from "../schema/event-migration";
import { eventParticipations, MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "../schema/event-participation";
import { events } from "../schema/events";

/** List an organization's operational events. Tenant ownership is always part of the query. */
export async function listEvents(orgId: string) {
  return dbAdmin.select().from(events).where(eq(events.orgId, orgId)).orderBy(asc(events.startDate), asc(events.slug));
}

/** A canonical event lookup. An event ID without its owning org is never sufficient. */
export async function getEventById(orgId: string, eventId: string) {
  const [event] = await dbAdmin
    .select()
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1);

  return event;
}

/** List participation for exactly one org-owned event, optionally narrowed by lifecycle status. */
export async function listEventParticipations(
  orgId: string,
  eventId: string,
  options: { status?: (typeof eventParticipations.$inferSelect.status)[] } = {},
) {
  const conditions = [eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)];
  if (options.status) conditions.push(inArray(eventParticipations.status, options.status));

  return dbAdmin
    .select()
    .from(eventParticipations)
    .where(and(...conditions))
    .orderBy(asc(eventParticipations.createdAt), asc(eventParticipations.id));
}

/** List published events for which this org-scoped profile has a member-visible participation record. */
export async function listMemberEvents(orgId: string, profileId: string) {
  return dbAdmin
    .select({ id: events.id, name: events.name, startDate: events.startDate, endDate: events.endDate })
    .from(events)
    .innerJoin(
      eventParticipations,
      and(
        eq(eventParticipations.orgId, events.orgId),
        eq(eventParticipations.eventId, events.id),
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.profileId, profileId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .where(and(eq(events.orgId, orgId), eq(events.status, "published")))
    .orderBy(asc(events.startDate), asc(events.slug));
}

export type LegacyCampYearEventResolution =
  | { status: "matched"; event: { id: string; orgId: string; name: string; slug: string; sourceYear: number } }
  | { status: "missing" }
  | { status: "ambiguous" };

/**
 * Transitional adapter for a year-based camp contract. It resolves only the explicit historical
 * main-event provenance mapping. It does not select an event by date, status, or server year.
 */
export async function resolveLegacyCampYearEvent(orgId: string, year: number): Promise<LegacyCampYearEventResolution> {
  const matches = await dbAdmin
    .select({
      id: events.id,
      orgId: events.orgId,
      name: events.name,
      slug: events.slug,
      sourceYear: legacyCampYearDetails.sourceYear,
    })
    .from(legacyCampYearDetails)
    .innerJoin(events, and(eq(events.orgId, legacyCampYearDetails.orgId), eq(events.id, legacyCampYearDetails.eventId)))
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.sourceYear, year)))
    .limit(2);

  if (matches.length === 0) return { status: "missing" };
  if (matches.length > 1) return { status: "ambiguous" };
  const event = matches[0];
  if (!event) return { status: "missing" };
  return { status: "matched", event };
}
