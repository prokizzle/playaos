import { redirect } from "next/navigation";

import { Calendar } from "lucide-react";
import type { Metadata } from "next";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

import { cancelRsvp, rsvpToMeeting } from "./actions";
import { MeetingRsvpCard } from "./meeting-rsvp-card";

export const metadata: Metadata = {
  title: "Meetings | Member",
  description: "View upcoming meetings and RSVP",
};

async function loadLegacyMeetings() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const currentYear = new Date().getFullYear();

  // Fetch all active meetings with date options and RSVP counts
  const { data: meetingsRaw } = await supabase
    .from("meetings")
    .select(
      `
      id,
      title,
      description,
      is_mandatory,
      target_group,
      date_options:meeting_date_options!meeting_date_options_meeting_id_fkey(
        id,
        starts_at,
        ends_at,
        location,
        rsvps:meeting_rsvps!meeting_rsvps_date_option_id_fkey(id)
      )
    `,
    )
    .eq("year", currentYear)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  // Fetch user's RSVPs to know which option they picked per meeting
  const { data: myRsvps } = await supabase
    .from("meeting_rsvps")
    .select("meeting_id, date_option_id")
    .eq("user_id", user.id);

  const rsvpMap = new Map<string, string>();
  for (const rsvp of myRsvps ?? []) {
    rsvpMap.set(rsvp.meeting_id, rsvp.date_option_id);
  }

  // Determine if user is a virgin burner for filtering
  const { data: application } = await supabase
    .from("applications")
    .select("burning_man_before")
    .eq("user_id", user.id)
    .eq("status", "approved")
    .maybeSingle();

  const isVirginBurner = application?.burning_man_before === false;

  // Fetch user's role for admin meeting filtering
  const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);

  // Filter meetings by target group eligibility
  const meetings = (meetingsRaw ?? [])
    .filter((m) => {
      if (m.target_group === "all_members") return true;
      if (m.target_group === "virgin_burners") return isVirginBurner;
      if (m.target_group === "admins") return isAdmin;
      return true;
    })
    .map((m) => ({
      ...m,
      date_options: m.date_options.map((opt) => ({
        ...opt,
        rsvp_count: opt.rsvps.length,
      })),
    }));

  return { meetings, rsvpMap };
}

export default async function MemberMeetingsPage() {
  const read = await (async () => {
    if (globalBackend() !== "playaos") return { ...(await loadLegacyMeetings()), scope: undefined };
    const { domains, member } = await requirePlayaosMember();
    // The shell's selected event (playa-0i3qp.11.140). Without a selection the page sends the active
    // year as on main: `GET /meetings` with no scope lists every active meeting, not one year's.
    const [loaded, profile] = await Promise.all([
      loadInSelectedScope(domains, async (selected) =>
        domains.meetings.listMeetings(selected ?? { year: await domains.importantDates.getActiveYear() }),
      ),
      domains.members.getById("me"),
    ]);
    if (loaded.kind === "pick") return "pick" as const;
    const rows = loaded.value;
    const isAdmin = member.role === "admin" || member.role === "super_admin";
    const meetings = rows
      .filter((m) => m.target_group !== "admins" || isAdmin)
      .filter((m) => m.target_group !== "virgin_burners" || profile?.burningManBefore === false)
      .map((m) => ({ ...m, date_options: m.date_options.map((opt) => ({ ...opt, rsvp_count: opt.rsvps.length })) }));
    const rsvpMap = new Map<string, string>();
    for (const meeting of meetings) {
      for (const option of meeting.date_options) {
        if (option.rsvps.some((rsvp) => rsvp.user.id === member.id)) rsvpMap.set(meeting.id, option.id);
      }
    }
    return { meetings, rsvpMap, scope: loaded.scope as EventSelectionScope | undefined };
  })();
  if (read === "pick") return <ScopeReloadNotice />;
  const { meetings, rsvpMap, scope } = read;

  // Split into upcoming (has future date options) and past
  const now = new Date();
  const upcoming = meetings.filter((m) => m.date_options.some((opt) => new Date(opt.starts_at) >= now));
  const past = meetings.filter((m) => m.date_options.every((opt) => new Date(opt.starts_at) < now));

  return (
    <ShellScopeMatch scope={scope}>
      <div className="space-y-8">
        <div>
          <h1 className="font-bold text-2xl">Meetings</h1>
          <p className="text-base-content/60">View upcoming meetings and RSVP to your preferred time</p>
        </div>

        {/* Upcoming Meetings */}
        <section>
          <div className="mb-4 flex items-center gap-2">
            <Calendar className="h-5 w-5 text-primary" />
            <h2 className="font-semibold text-lg">Upcoming</h2>
            <span className="badge badge-outline">{upcoming.length}</span>
          </div>

          {upcoming.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {upcoming.map((meeting) => (
                <MeetingRsvpCard
                  key={meeting.id}
                  meeting={meeting}
                  currentRsvpOptionId={rsvpMap.get(meeting.id) ?? null}
                  actions={{ rsvpToMeeting, cancelRsvp }}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-lg border py-12 text-center text-base-content/60">
              <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p>No upcoming meetings.</p>
            </div>
          )}
        </section>

        {/* Past Meetings */}
        {past.length > 0 && (
          <section>
            <div className="mb-4 flex items-center gap-2">
              <Calendar className="h-5 w-5 text-base-content/40" />
              <h2 className="font-semibold text-base-content/60 text-lg">Past</h2>
              <span className="badge badge-ghost badge-sm">{past.length}</span>
            </div>

            <div className="grid gap-4 opacity-60 md:grid-cols-2">
              {past.map((meeting) => (
                <MeetingRsvpCard
                  key={meeting.id}
                  meeting={meeting}
                  currentRsvpOptionId={rsvpMap.get(meeting.id) ?? null}
                  actions={{ rsvpToMeeting, cancelRsvp }}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </ShellScopeMatch>
  );
}
