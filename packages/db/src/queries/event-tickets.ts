import { and, asc, eq, isNull, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { campParticipationDetails, eventParticipations } from "../schema/event-participation";
import { profiles } from "../schema/profiles";

type EventTicketFilters = {
  /** Filter to a single member. */
  userId?: string;
  /** Filter by ticket status; `null` keeps rows with no status. */
  ticketStatus?: NonNullable<(typeof campParticipationDetails.$inferSelect)["ticketStatus"]> | null;
  /** Filter by vehicle-pass status. */
  vehiclePassStatus?: NonNullable<(typeof campParticipationDetails.$inferSelect)["vehiclePassStatus"]>;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/**
 * One event's ticket and vehicle-pass rows (ADR-132): every participation in the event, with its
 * camp details (null when none) and member identity. Rows of other events, including same-year
 * ones, never appear. dbAdmin bypasses RLS, so callers must authorize the actor for this event.
 */
export async function listEventTicketRows(orgId: string, eventId: string, filters: EventTicketFilters = {}) {
  const conditions: SQL[] = [eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)];
  if (filters.userId !== undefined) conditions.push(eq(eventParticipations.profileId, filters.userId));
  if (filters.ticketStatus === null) conditions.push(isNull(campParticipationDetails.ticketStatus));
  else if (filters.ticketStatus !== undefined) {
    conditions.push(eq(campParticipationDetails.ticketStatus, filters.ticketStatus));
  }
  if (filters.vehiclePassStatus !== undefined) {
    conditions.push(eq(campParticipationDetails.vehiclePassStatus, filters.vehiclePassStatus));
  }

  let query = dbAdmin
    .select({
      participationId: eventParticipations.id,
      orgId: eventParticipations.orgId,
      eventId: eventParticipations.eventId,
      userId: eventParticipations.profileId,
      participationStatus: eventParticipations.status,
      attendanceResponse: eventParticipations.attendanceResponse,
      ticketStatus: campParticipationDetails.ticketStatus,
      ticketConfirmationNumber: campParticipationDetails.ticketConfirmationNumber,
      ticketNotes: campParticipationDetails.ticketNotes,
      hasWillCallTicket: campParticipationDetails.hasWillCallTicket,
      vehiclePassStatus: campParticipationDetails.vehiclePassStatus,
      vehiclePassConfirmation: campParticipationDetails.vehiclePassConfirmation,
      name: profiles.name,
      email: profiles.email,
    })
    .from(eventParticipations)
    .innerJoin(
      profiles,
      and(eq(profiles.orgId, eventParticipations.orgId), eq(profiles.id, eventParticipations.profileId)),
    )
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.orgId, eventParticipations.orgId),
        eq(campParticipationDetails.eventId, eventParticipations.eventId),
        eq(campParticipationDetails.participationId, eventParticipations.id),
      ),
    )
    .where(and(...conditions))
    .orderBy(asc(profiles.name), asc(eventParticipations.profileId))
    .$dynamic();

  if (filters.limit !== undefined) query = query.limit(filters.limit);
  if (filters.offset !== undefined) query = query.offset(filters.offset);
  return query;
}
