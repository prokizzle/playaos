import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/events
 * Returns active summer camp events with user's RSVPs and task signups.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const year = new Date().getFullYear();

    const [eventsRes, rsvpsRes, tasksRes, signupsRes] = await Promise.all([
      supabase.from("summer_camp_events").select("*").eq("year", year).eq("is_active", true),
      supabase.from("summer_camp_rsvps").select("*").eq("user_id", user.id),
      supabase.from("summer_camp_tasks").select("*").eq("is_active", true),
      supabase.from("summer_camp_task_signups").select("*").eq("user_id", user.id),
    ]);

    if (eventsRes.error) throw eventsRes.error;
    if (rsvpsRes.error) throw rsvpsRes.error;
    if (tasksRes.error) throw tasksRes.error;
    if (signupsRes.error) throw signupsRes.error;

    const rsvpMap = new Map((rsvpsRes.data ?? []).map((r) => [r.event_id, r]));
    const signupMap = new Map((signupsRes.data ?? []).map((s) => [s.task_id, s]));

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

    const tasks = (tasksRes.data ?? []).map((t) => {
      const signup = signupMap.get(t.id);
      return {
        id: t.id,
        eventId: t.event_id,
        title: t.title,
        description: t.description,
        category: t.category,
        maxSignups: t.max_signups,
        requiredSkills: t.required_skills,
        estimatedHours: t.estimated_hours,
        isSignedUp: !!signup,
        signupId: signup?.id ?? null,
      };
    });

    return apiSuccess({ events, tasks, year });
  } catch (error) {
    logError(error, { action: "member/events" });
    return apiError("Failed to fetch events", 500);
  }
}
