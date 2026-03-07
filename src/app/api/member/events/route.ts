import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { summerCampEvents, summerCampRsvps, summerCampTaskSignups, summerCampTasks } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/events
 * Returns active summer camp events with user's RSVPs and task signups.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const year = new Date().getFullYear();
    const orgId = user.orgId;

    const [eventsData, rsvpsData, tasksData, signupsData] = await Promise.all([
      db.query.summerCampEvents.findMany({
        where: and(
          eq(summerCampEvents.year, year),
          eq(summerCampEvents.isActive, true),
          eq(summerCampEvents.orgId, orgId),
        ),
      }),
      db.query.summerCampRsvps.findMany({
        where: and(eq(summerCampRsvps.userId, user.id), eq(summerCampRsvps.orgId, orgId)),
      }),
      db.query.summerCampTasks.findMany({
        where: and(eq(summerCampTasks.isActive, true), eq(summerCampTasks.orgId, orgId)),
      }),
      db.query.summerCampTaskSignups.findMany({
        where: and(eq(summerCampTaskSignups.userId, user.id), eq(summerCampTaskSignups.orgId, orgId)),
      }),
    ]);

    const rsvpMap = new Map(rsvpsData.map((r) => [r.eventId, r]));
    const signupMap = new Map(signupsData.map((s) => [s.taskId, s]));

    const events = eventsData.map((e) => {
      const rsvp = rsvpMap.get(e.id);
      return {
        id: e.id,
        name: e.name,
        startDate: e.startDate,
        endDate: e.endDate,
        location: e.location,
        description: e.description,
        maxAttendees: e.maxAttendees,
        rsvp: rsvp
          ? {
              id: rsvp.id,
              status: rsvp.status,
              nightsAttending: rsvp.nightsAttending,
              isDayTripOnly: rsvp.isDayTripOnly,
              dietaryRestrictions: rsvp.dietaryRestrictions,
              notes: rsvp.notes,
            }
          : null,
      };
    });

    const taskList = tasksData.map((t) => {
      const signup = signupMap.get(t.id);
      return {
        id: t.id,
        eventId: t.eventId,
        title: t.title,
        description: t.description,
        category: t.category,
        maxSignups: t.maxSignups,
        requiredSkills: t.requiredSkills,
        estimatedHours: t.estimatedHours,
        isSignedUp: !!signup,
        signupId: signup?.id ?? null,
      };
    });

    return apiSuccess({ events, tasks: taskList, year });
  } catch (error) {
    logError(error, { action: "member/events" });
    return apiError("Failed to fetch events", 500);
  }
}
