import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { assertEventHasCapacity, assertValidRsvpTransition, type RsvpStatus } from "@/lib/contracts/summer-camp";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import type { Database } from "@/types/database";

type SummerCampRsvpInsert = Database["public"]["Tables"]["summer_camp_rsvps"]["Insert"];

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
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = rsvpSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { eventId, nightsAttending, isDayTripOnly, dietaryRestrictions, notes } = validated.data;

    const rsvpData: SummerCampRsvpInsert = {
      user_id: user.id,
      event_id: eventId,
      status: "confirmed",
      nights_attending: nightsAttending,
      is_day_trip_only: isDayTripOnly,
      dietary_restrictions: dietaryRestrictions ?? null,
      notes: notes ?? null,
      owes_food: true,
      updated_at: new Date().toISOString(),
    };

    // Fetch existing RSVP (with status for transition check), event capacity, and confirmed RSVP count in parallel
    const [existingResult, eventResult, countResult] = await Promise.all([
      supabase
        .from("summer_camp_rsvps")
        .select("id, status")
        .eq("user_id", user.id)
        .eq("event_id", eventId)
        .maybeSingle(),
      supabase.from("summer_camp_events").select("max_attendees").eq("id", eventId).maybeSingle(),
      supabase
        .from("summer_camp_rsvps")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eventId)
        .eq("status", "confirmed"),
    ]);

    if (existingResult.error || eventResult.error || countResult.error) {
      logError(existingResult.error ?? eventResult.error ?? countResult.error, {
        action: "member/events/rsvp.capacityCheck",
      });
      return apiError("Failed to check event capacity", 500);
    }

    const existing = existingResult.data;
    const event = eventResult.data;
    const confirmedCount = countResult.count;

    if (!event) {
      return apiError("Event not found", 404);
    }

    // Assert contract invariants — return 409 on violation
    try {
      assertValidRsvpTransition((existing?.status ?? null) as RsvpStatus | null, "confirmed");
      // Enforce capacity for new RSVPs and for pending→confirmed transitions (both add a confirmed slot)
      if (!existing || existing.status !== "confirmed") {
        assertEventHasCapacity(confirmedCount ?? 0, event.max_attendees ?? null);
      }
    } catch (contractError) {
      return apiError(contractError instanceof Error ? contractError.message : "Contract violation", 409);
    }

    if (existing) {
      const { error: updateError } = await supabase.from("summer_camp_rsvps").update(rsvpData).eq("id", existing.id);

      if (updateError) {
        return apiError("Failed to update RSVP", 500);
      }

      return apiSuccess({ id: existing.id, updated: true });
    }

    const { data, error: insertError } = await supabase
      .from("summer_camp_rsvps")
      .insert(rsvpData)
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
