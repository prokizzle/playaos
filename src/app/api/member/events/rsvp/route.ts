import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { summerCampRsvps } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const rsvpSchema = z.object({
  eventId: z.string().uuid("Invalid event ID"),
  nightsAttending: z.array(z.string()).default([]),
  isDayTripOnly: z.boolean().default(false),
  dietaryRestrictions: z.string().nullish(),
  notes: z.string().nullish(),
});

/**
 * POST /api/member/events/rsvp
 * Creates or updates an RSVP for a summer camp event.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const orgId = user.orgId;
    const body = await request.json();
    const validated = rsvpSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { eventId, nightsAttending, isDayTripOnly, dietaryRestrictions, notes } = validated.data;

    // Check for existing RSVP
    const existing = await db.query.summerCampRsvps.findFirst({
      columns: { id: true },
      where: and(
        eq(summerCampRsvps.userId, user.id),
        eq(summerCampRsvps.eventId, eventId),
        eq(summerCampRsvps.orgId, orgId),
      ),
    });

    if (existing) {
      await db
        .update(summerCampRsvps)
        .set({
          status: "confirmed",
          nightsAttending,
          isDayTripOnly,
          dietaryRestrictions: dietaryRestrictions ?? null,
          notes: notes ?? null,
          owesFood: true,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(summerCampRsvps.id, existing.id));

      return apiSuccess({ id: existing.id, updated: true });
    }

    const [inserted] = await db
      .insert(summerCampRsvps)
      .values({
        userId: user.id,
        eventId,
        status: "confirmed",
        nightsAttending,
        isDayTripOnly,
        dietaryRestrictions: dietaryRestrictions ?? null,
        notes: notes ?? null,
        owesFood: true,
        orgId,
      })
      .returning({ id: summerCampRsvps.id });

    return apiSuccess({ id: inserted.id, updated: false }, 201);
  } catch (error) {
    logError(error, { action: "member/events/rsvp" });
    return apiError("Failed to submit RSVP", 500);
  }
}
