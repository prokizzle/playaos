import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = rsvpSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { eventId, nightsAttending, isDayTripOnly, dietaryRestrictions, notes } = validated.data;

    const rsvpData = {
      user_id: user.id,
      event_id: eventId,
      status: "confirmed",
      nights_attending: nightsAttending,
      is_day_trip_only: isDayTripOnly,
      dietary_restrictions: dietaryRestrictions ?? null,
      notes: notes ?? null,
      owes_food: true,
      updated_at: new Date().toISOString(),
    } as Record<string, unknown>;

    // Check for existing RSVP
    const { data: existing } = await supabase
      .from("summer_camp_rsvps")
      .select("id")
      .eq("user_id", user.id)
      .eq("event_id", eventId)
      .maybeSingle();

    if (existing) {
      const { error: updateError } = await supabase.from("summer_camp_rsvps").update(rsvpData).eq("id", existing.id);

      if (updateError) {
        return apiError("Failed to update RSVP", 500);
      }

      return apiSuccess({ id: existing.id, updated: true });
    }

    const { data, error: insertError } = await supabase
      .from("summer_camp_rsvps")
      .insert(rsvpData as never)
      .select("id")
      .single();

    if (insertError) {
      return apiError("Failed to create RSVP", 500);
    }

    return apiSuccess({ id: data.id, updated: false }, 201);
  } catch (error) {
    logError(error, { action: "member/events/rsvp" });
    return apiError("Failed to submit RSVP", 500);
  }
}
