import { and, asc, count, eq, inArray } from "drizzle-orm";
import { Calendar } from "lucide-react";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { summerCampEvents, summerCampRsvps, summerCampTaskSignups, summerCampTasks } from "@/lib/drizzle/schema/schema";

import { PostSignupView } from "./post-signup-view";
import { PreSignupView } from "./pre-signup-view";
import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "./types";

export default async function MemberSummerCampPage() {
  const { profileId, orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Get current year's summer camp event
  const eventRow = await db.query.summerCampEvents.findFirst({
    where: and(eq(summerCampEvents.year, year), eq(summerCampEvents.isActive, true), eq(summerCampEvents.orgId, orgId)),
  });

  if (!eventRow) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Summer Camp</h1>
        <SectionCard>
          <div className="py-8 text-center">
            <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p className="text-base-content/60">No Summer Camp event scheduled for {year} yet.</p>
            <p className="text-base-content/60 text-sm">Check back later for details!</p>
          </div>
        </SectionCard>
      </div>
    );
  }

  const typedEvent = eventRow as unknown as SummerCampEvent;

  // Get user's RSVP
  const rsvpRow = await db.query.summerCampRsvps.findFirst({
    where: and(
      eq(summerCampRsvps.userId, profileId),
      eq(summerCampRsvps.eventId, eventRow.id),
      eq(summerCampRsvps.orgId, orgId),
    ),
  });

  const typedRsvp = rsvpRow as unknown as SummerCampRSVP | null;

  // Get confirmed attendees with profile info
  const attendeesRaw = await db.query.summerCampRsvps.findMany({
    where: and(
      eq(summerCampRsvps.eventId, eventRow.id),
      eq(summerCampRsvps.status, "confirmed"),
      eq(summerCampRsvps.orgId, orgId),
    ),
    with: {
      profile: { columns: { name: true, playaName: true, profilePhotoPath: true } },
    },
  });

  const typedAttendees: SummerCampAttendee[] = attendeesRaw.map((a) => ({
    user_id: a.userId,
    nights_attending: (a.nightsAttending ?? []) as string[],
    is_day_trip_only: (a.isDayTripOnly ?? false) as boolean,
    profile: {
      name: a.profile?.name ?? null,
      playa_name: a.profile?.playaName ?? null,
      profile_photo_path: a.profile?.profilePhotoPath ?? null,
    },
  }));

  // Get tasks for this event with signup count
  const tasksRaw = await db
    .select()
    .from(summerCampTasks)
    .where(
      and(
        eq(summerCampTasks.eventId, eventRow.id),
        eq(summerCampTasks.isActive, true),
        eq(summerCampTasks.orgId, orgId),
      ),
    )
    .orderBy(asc(summerCampTasks.category));

  const taskIds = tasksRaw.map((t) => t.id);
  const signupCounts =
    taskIds.length > 0
      ? await db
          .select({ taskId: summerCampTaskSignups.taskId, signupCount: count() })
          .from(summerCampTaskSignups)
          .where(inArray(summerCampTaskSignups.taskId, taskIds))
          .groupBy(summerCampTaskSignups.taskId)
      : [];
  const signupCountMap = new Map(signupCounts.map((r) => [r.taskId, r.signupCount]));

  const tasks = tasksRaw.map((t) => ({
    ...t,
    signups: [{ count: signupCountMap.get(t.id) ?? 0 }],
  }));

  // Get user's task signups
  const userSignupsRaw = await db.query.summerCampTaskSignups.findMany({
    where: and(eq(summerCampTaskSignups.userId, profileId), eq(summerCampTaskSignups.orgId, orgId)),
    columns: { taskId: true },
  });

  const signedUpTaskIds = new Set(userSignupsRaw.map((s) => s.taskId));

  const isSignedUp = typedRsvp && typedRsvp.status !== "cancelled";

  if (isSignedUp) {
    return (
      <PostSignupView
        event={typedEvent}
        rsvp={typedRsvp}
        attendees={typedAttendees}
        tasks={tasks}
        signedUpTaskIds={signedUpTaskIds}
        userId={profileId}
      />
    );
  }

  return <PreSignupView event={typedEvent} attendees={typedAttendees} existingRsvp={typedRsvp} userId={profileId} />;
}
