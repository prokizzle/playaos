import { Calendar } from "lucide-react";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

import { PostSignupView } from "./post-signup-view";
import { PreSignupView } from "./pre-signup-view";
import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "./types";

export default async function MemberSummerCampPage() {
  if (globalBackend() === "playaos") {
    const { domains, member } = await requirePlayaosMember();
    // Summer-camp rows are not ADR-132 events: the page picks the one whose year is the shell scope's
    // camp year (playa-0i3qp.11.140). A selected event's year comes from the member bootstrap, which
    // also checks the selection; without one, the active year exactly as on main.
    const loaded = await loadInSelectedScope(domains, async (scope) =>
      scope ? (await domains.memberPortal.getOnboarding(scope)).year : domains.importantDates.getActiveYear(),
    );
    if (loaded.kind === "pick") return <ScopeReloadNotice />;
    const year = loaded.value;
    const { event, rsvp, attendees } = await domains.summerCamp.page(member.id, year);
    return (
      <ShellScopeMatch scope={loaded.scope}>
        {!event ? (
          <NoSummerCamp year={year} />
        ) : rsvp && rsvp.status !== "cancelled" ? (
          <PostSignupView event={event} rsvp={rsvp} attendees={attendees} />
        ) : (
          <PreSignupView event={event} attendees={attendees} existingRsvp={rsvp} />
        )}
      </ShellScopeMatch>
    );
  }
  return legacySummerCampPage();
}

/** The legacy backend's summer camp: the calendar year, read from Supabase, with no event scope. */
async function legacySummerCampPage() {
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

  if (!event) return <NoSummerCamp year={year} />;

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

  const isSignedUp = typedRsvp && typedRsvp.status !== "cancelled";

  if (isSignedUp) {
    return <PostSignupView event={typedEvent} rsvp={typedRsvp} attendees={typedAttendees} />;
  }

  return <PreSignupView event={typedEvent} attendees={typedAttendees} existingRsvp={typedRsvp} />;
}

function NoSummerCamp({ year }: { year: number }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Summer Camp</h1>
        <p className="text-base-content/60">Pre-burn work weekend</p>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body text-center">
          <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
          <p className="text-base-content/60">No Summer Camp event scheduled for {year} yet.</p>
          <p className="text-base-content/60 text-sm">Check back later for details!</p>
        </div>
      </div>
    </div>
  );
}
