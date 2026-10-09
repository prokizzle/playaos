import { dbAdmin } from "@playa-os/db/client";
import { profiles, summerCampEvents, summerCampRsvps } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { and, count, desc, eq } from "drizzle-orm";

import { assertEventHasCapacity, assertValidRsvpTransition, type RsvpStatus } from "../contracts/summer-camp";

/**
 * Summer-camp (work-weekend) events + member RSVPs (PLA-1270).
 *
 * Capacity and the RSVP status machine come from the ported contracts
 * (`../contracts/summer-camp`). Writes go through `dbAdmin` (the portal server
 * action is the authority); the RLS policies on both tables are the
 * defense-in-depth for the `/api/v1` (dbRls) path.
 */

export type SummerCampEvent = typeof summerCampEvents.$inferSelect;
export type SummerCampRsvp = typeof summerCampRsvps.$inferSelect;

export interface UpsertSummerCampRsvpInput {
  orgId: string;
  /** The acting member's profile id. */
  profileId: string;
  eventId: string;
  nightsAttending: string[];
  isDayTripOnly: boolean;
  dietaryRestrictions: string | null;
  notes: string | null;
}

export async function listActiveSummerCampEvents(orgId: string): Promise<SummerCampEvent[]> {
  return dbAdmin
    .select()
    .from(summerCampEvents)
    .where(and(eq(summerCampEvents.orgId, orgId), eq(summerCampEvents.isActive, true)))
    .orderBy(desc(summerCampEvents.startDate));
}

export async function getSummerCampEvent(orgId: string, eventId: string): Promise<SummerCampEvent | null> {
  const row = await dbAdmin.query.summerCampEvents.findFirst({
    where: and(eq(summerCampEvents.id, eventId), eq(summerCampEvents.orgId, orgId)),
  });
  return row ?? null;
}

export async function getSummerCampRsvp(
  orgId: string,
  profileId: string,
  eventId: string,
): Promise<SummerCampRsvp | null> {
  const row = await dbAdmin.query.summerCampRsvps.findFirst({
    where: and(
      eq(summerCampRsvps.orgId, orgId),
      eq(summerCampRsvps.userId, profileId),
      eq(summerCampRsvps.eventId, eventId),
    ),
  });
  return row ?? null;
}

/**
 * Create or confirm the acting member's RSVP. Locks the event row so the
 * capacity check and the insert cannot race (the PLA-1233 shape).
 */
export async function upsertSummerCampRsvp(input: UpsertSummerCampRsvpInput): Promise<SummerCampRsvp> {
  const { orgId, profileId, eventId, nightsAttending, isDayTripOnly, dietaryRestrictions, notes } = input;

  return dbAdmin.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(summerCampEvents)
      .where(and(eq(summerCampEvents.id, eventId), eq(summerCampEvents.orgId, orgId)))
      .for("update");
    if (!event?.isActive) throw new NotFoundError("Summer camp event", eventId);

    const [existing] = await tx
      .select()
      .from(summerCampRsvps)
      .where(
        and(
          eq(summerCampRsvps.orgId, orgId),
          eq(summerCampRsvps.userId, profileId),
          eq(summerCampRsvps.eventId, eventId),
        ),
      );

    const values = {
      nightsAttending,
      isDayTripOnly,
      dietaryRestrictions,
      notes,
      status: "confirmed",
    };

    if (existing) assertValidRsvpTransition(existing.status as RsvpStatus, "confirmed");

    // Confirming a second seat (new RSVP, or pending/cancelled -> confirmed) can
    // oversubscribe; staying confirmed does not change the count.
    if (existing?.status !== "confirmed") {
      const [confirmed] = await tx
        .select({ value: count() })
        .from(summerCampRsvps)
        .where(
          and(
            eq(summerCampRsvps.orgId, orgId),
            eq(summerCampRsvps.eventId, eventId),
            eq(summerCampRsvps.status, "confirmed"),
          ),
        );
      assertEventHasCapacity(Number(confirmed?.value ?? 0), event.maxAttendees);
    }

    if (existing) {
      const [updated] = await tx
        .update(summerCampRsvps)
        .set(values)
        .where(eq(summerCampRsvps.id, existing.id))
        .returning();
      if (!updated) throw new NotFoundError("Summer camp RSVP", existing.id);
      return updated;
    }

    const [created] = await tx
      .insert(summerCampRsvps)
      .values({ orgId, userId: profileId, eventId, ...values })
      .returning();
    if (!created) throw new Error("Summer camp RSVP insert returned no row");
    return created;
  });
}

export async function cancelSummerCampRsvp(input: {
  orgId: string;
  profileId: string;
  eventId: string;
}): Promise<SummerCampRsvp> {
  const { orgId, profileId, eventId } = input;
  const existing = await getSummerCampRsvp(orgId, profileId, eventId);
  if (!existing) throw new NotFoundError("Summer camp RSVP", eventId);

  assertValidRsvpTransition(existing.status as RsvpStatus, "cancelled");
  const [updated] = await dbAdmin
    .update(summerCampRsvps)
    .set({ status: "cancelled" })
    .where(eq(summerCampRsvps.id, existing.id))
    .returning();
  // The row was deleted between the read and the update.
  if (!updated) throw new NotFoundError("Summer camp RSVP", eventId);
  return updated;
}

/** Shared attendee presentation omits private dietary, payment and member notes. */
export async function listSummerCampAttendees(orgId: string, eventId: string) {
  const event = await getSummerCampEvent(orgId, eventId);
  if (!event?.isActive) throw new NotFoundError("Summer camp event", eventId);
  const rows = await dbAdmin
    .select({
      profileId: summerCampRsvps.userId,
      nightsAttending: summerCampRsvps.nightsAttending,
      isDayTripOnly: summerCampRsvps.isDayTripOnly,
      profile: { name: profiles.name, playaName: profiles.playaName, profilePhotoPath: profiles.profilePhotoPath },
    })
    .from(summerCampRsvps)
    .innerJoin(profiles, and(eq(profiles.id, summerCampRsvps.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(summerCampRsvps.orgId, orgId),
        eq(summerCampRsvps.eventId, eventId),
        eq(summerCampRsvps.status, "confirmed"),
      ),
    );
  return rows.map((row) => ({
    ...row,
    nightsAttending: Array.isArray(row.nightsAttending)
      ? row.nightsAttending.filter((night): night is string => typeof night === "string")
      : [],
  }));
}
