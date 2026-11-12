/**
 * Event-scoped ticket and vehicle-pass reads and writes for /api/v1 (ADR-132, playa-0i3qp.11.3.7).
 *
 * The annual path stays on `member_camp_years`; an event reads and writes its own
 * `camp_participation_details` through the shared participation writer and never creates a
 * participation (an admin edit to an event the member is not in is a 404).
 */
import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { writeParticipation } from "@playa-os/portal-data/participation/write";

import { ApiError } from "../../../lib/errors";
import {
  eventScopeQuery,
  resolveEmbedYearedEventScope,
  resolveYearedEventScope,
  type YearedEventScope,
} from "../../../lib/event-scope";

/**
 * Query for an event PUT: the path names the event, so `year` only labels an undated one.
 * The shared description talks about a year matching several events, which cannot happen here.
 */
export const eventPutQuery = {
  year: eventScopeQuery.year.openapi({
    description:
      "Camp-year label for an event with no start date or camp-year mapping (required for one). For a dated event it may be sent but must match the event's year. Without it, a mapped event takes its mapped camp year.",
  }),
};

export type TicketFields = Partial<{
  ticketStatus: "have_ticket" | "need_ticket" | "step_enrolled" | "low_income_approved" | null;
  ticketConfirmationNumber: string | null;
  vehiclePassStatus: "need_pass" | "have_pass" | "not_needed" | null;
  vehiclePassConfirmation: string | null;
}>;

/** Who is reading: an active camp admin sees every event; anyone else only participant-visible ones. */
export type ListAudience = "admin" | "member";

/**
 * The scope of a list request (playa-0i3qp.11.100): the shared rule (404 / 400 / 409
 * EVENT_REQUIRED), and the configured camp year when neither `eventId` nor `year` is sent.
 * `member_camp_years` has no event_id, so an unscoped list would return every year's rows,
 * an event year's annual mirror among them labelled as annual. A member read follows ADR-128
 * like the embed routes: a draft is 404 as if foreign, an archived event stays readable, and a
 * 409 lists only published candidates.
 */
export async function resolveListScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  audience: ListAudience,
): Promise<YearedEventScope> {
  return audience === "admin" ? resolveYearedEventScope(orgId, params) : resolveEmbedYearedEventScope(orgId, params);
}

/** Write ticket/pass fields to the member's participation in the event; 404 when they have none. */
export async function writeEventTicketFields(
  orgId: string,
  memberId: string,
  eventId: string,
  fields: TicketFields,
): Promise<void> {
  const result = await dbAdmin.transaction((tx) =>
    writeParticipation(tx as unknown as Tx, { orgId, profileId: memberId, scope: { eventId } }, fields, {
      create: false,
    }),
  );
  if (result.event.status !== "written") {
    throw new ApiError("Member has no participation in this event", "PARTICIPATION_NOT_FOUND", 404);
  }
}
