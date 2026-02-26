import { Calendar } from "lucide-react";

import { createClient } from "@/lib/supabase/server";

import { PostSignupView } from "./post-signup-view";
import { PreSignupView } from "./pre-signup-view";
import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "./types";

export default async function MemberSummerCampPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return <div>Please log in to access Summer Camp.</div>;
  }

  // Get current year's summer camp event
  const { data: event } = await supabase
    .from("summer_camp_events")
    .select("*")
    .eq("year", year)
    .eq("is_active", true)
    .single();

  if (!event) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-2xl">Summer Camp</h1>
          <p className="text-base-content/60">Pre-burn work weekend</p>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body text-center">
            <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p className="text-base-content/60">No Summer Camp event scheduled for {year} yet.</p>
            <p className="text-base-content/60 text-sm">Check back later for details!</p>
          </div>
        </div>
      </div>
    );
  }

  const typedEvent = event as unknown as SummerCampEvent;

  // Get user's RSVP
  const { data: rsvp } = await supabase
    .from("summer_camp_rsvps")
    .select("*")
    .eq("user_id", user.id)
    .eq("event_id", event.id)
    .single();

  const typedRsvp = rsvp as unknown as SummerCampRSVP | null;

  // Get confirmed attendees with profile info
  const { data: attendees } = await supabase
    .from("summer_camp_rsvps")
    .select(`
      *,
      profile:profiles!user_id(name, playa_name, profile_photo_path)
    `)
    .eq("event_id", event.id)
    .eq("status", "confirmed");

  const typedAttendees = (
    (attendees ?? []) as unknown as Array<
      Record<string, unknown> & { profile: Record<string, unknown> | Record<string, unknown>[] }
    >
  ).map((a) => ({
    user_id: a.user_id as string,
    nights_attending: (a.nights_attending ?? []) as string[],
    is_day_trip_only: (a.is_day_trip_only ?? false) as boolean,
    profile: Array.isArray(a.profile) ? a.profile[0] : a.profile,
  })) as SummerCampAttendee[];

  // Get tasks for this event
  const { data: tasks } = await supabase
    .from("summer_camp_tasks")
    .select(`
      *,
      signups:summer_camp_task_signups(count)
    `)
    .eq("event_id", event.id)
    .eq("is_active", true)
    .order("category", { ascending: true });

  // Get user's task signups
  const { data: userSignups } = await supabase
    .from("summer_camp_task_signups")
    .select("task_id")
    .eq("user_id", user.id);

  const signedUpTaskIds = new Set(userSignups?.map((s) => s.task_id) ?? []);

  const isSignedUp = typedRsvp && typedRsvp.status !== "cancelled";

  if (isSignedUp) {
    return (
      <PostSignupView
        event={typedEvent}
        rsvp={typedRsvp}
        attendees={typedAttendees}
        tasks={tasks ?? []}
        signedUpTaskIds={signedUpTaskIds}
        userId={user.id}
      />
    );
  }

  return <PreSignupView event={typedEvent} attendees={typedAttendees} existingRsvp={typedRsvp} userId={user.id} />;
}
