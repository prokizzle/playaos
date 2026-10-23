import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";

/**
 * GET /api/member/events
 * Returns active summer camp events with user's RSVPs.
 */
export async function GET(request: NextRequest) {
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
    const year = new Date().getFullYear();

    const [eventsRes, rsvpsRes] = await Promise.all([
      supabase.from("summer_camp_events").select("*").eq("year", year).eq("is_active", true),
      supabase.from("summer_camp_rsvps").select("*").eq("user_id", user.id),
    ]);

    if (eventsRes.error) throw eventsRes.error;
    if (rsvpsRes.error) throw rsvpsRes.error;

    const rsvpMap = new Map((rsvpsRes.data ?? []).map((r) => [r.event_id, r]));

    const events = (eventsRes.data ?? []).map((e) => {
      const rsvp = rsvpMap.get(e.id);
      return {
        id: e.id,
        name: e.name,
        startDate: e.start_date,
        endDate: e.end_date,
        location: e.location,
        description: e.description,
        maxAttendees: e.max_attendees,
        rsvp: rsvp
          ? {
              id: rsvp.id,
              status: rsvp.status,
              nightsAttending: rsvp.nights_attending,
              isDayTripOnly: rsvp.is_day_trip_only,
              dietaryRestrictions: rsvp.dietary_restrictions,
              notes: rsvp.notes,
            }
          : null,
      };
    });

    return apiSuccess({ events, year });
  } catch (error) {
    logError(error, { action: "member/events" });
    return apiError("Failed to fetch events", 500);
  }
}
