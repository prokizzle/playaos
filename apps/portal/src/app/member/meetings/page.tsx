import { dbAdmin } from "@playa-os/db/client";
import { applications, meetingDateOptions, meetingRsvps, meetings, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Calendar } from "lucide-react";
import type { Metadata } from "next";

import { MeetingRsvpCard } from "./meeting-rsvp-card";

export const metadata: Metadata = {
  title: "Meetings | Member",
  description: "View upcoming meetings and RSVP",
};

export default async function MemberMeetingsPage() {
  const { profileId, orgId } = await requireOrgContext();

  // V3: align with admin (which now uses active-year via getActiveYear).
  // Without this, admin-created meetings for active-year ≠ server-year are invisible to members.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings
        </h1>
        <p className="text-base-content/60">No active camp year — meetings will appear here once one is set.</p>
      </div>
    );
  }
  const currentYear = activeYear.year;

  // Fetch all active meetings using dbAdmin.select to avoid TypeScript recursion with deep with clauses
  const meetingsRows = await dbAdmin
    .select({
      id: meetings.id,
      title: meetings.title,
      description: meetings.description,
      isMandatory: meetings.isMandatory,
      targetGroup: meetings.targetGroup,
    })
    .from(meetings)
    .where(and(eq(meetings.year, currentYear), eq(meetings.isActive, true), eq(meetings.orgId, orgId)))
    .orderBy(desc(meetings.createdAt));

  const meetingIds = meetingsRows.map((m) => m.id);

  // Fetch date options with RSVP counts
  const dateOptionsRows =
    meetingIds.length > 0
      ? await dbAdmin
          .select({
            id: meetingDateOptions.id,
            meetingId: meetingDateOptions.meetingId,
            startsAt: meetingDateOptions.startsAt,
            endsAt: meetingDateOptions.endsAt,
            location: meetingDateOptions.location,
          })
          .from(meetingDateOptions)
          .where(inArray(meetingDateOptions.meetingId, meetingIds))
      : [];

  const dateOptionIds = dateOptionsRows.map((o) => o.id);

  // Fetch RSVP counts per date option
  const rsvpCountRows =
    dateOptionIds.length > 0
      ? await dbAdmin
          .select({
            dateOptionId: meetingRsvps.dateOptionId,
            id: meetingRsvps.id,
          })
          .from(meetingRsvps)
          .where(inArray(meetingRsvps.dateOptionId, dateOptionIds))
      : [];

  const rsvpCountByOption = new Map<string, number>();
  for (const r of rsvpCountRows) {
    rsvpCountByOption.set(r.dateOptionId, (rsvpCountByOption.get(r.dateOptionId) ?? 0) + 1);
  }

  // Group date options by meetingId
  const optionsByMeeting = new Map<
    string,
    Array<{ id: string; starts_at: string; ends_at: string | null; location: string | null; rsvp_count: number }>
  >();
  for (const opt of dateOptionsRows) {
    const list = optionsByMeeting.get(opt.meetingId) ?? [];
    list.push({
      id: opt.id,
      starts_at: opt.startsAt,
      ends_at: opt.endsAt ?? null,
      location: opt.location ?? null,
      rsvp_count: rsvpCountByOption.get(opt.id) ?? 0,
    });
    optionsByMeeting.set(opt.meetingId, list);
  }

  // Fetch user's RSVPs to know which option they picked per meeting
  const myRsvps = await dbAdmin
    .select({
      meetingId: meetingRsvps.meetingId,
      dateOptionId: meetingRsvps.dateOptionId,
    })
    .from(meetingRsvps)
    .where(and(eq(meetingRsvps.userId, profileId), eq(meetingRsvps.orgId, orgId)));

  const rsvpMap = new Map<string, string>();
  for (const rsvp of myRsvps) {
    rsvpMap.set(rsvp.meetingId, rsvp.dateOptionId);
  }

  // Determine if user is a virgin burner for filtering
  const application = await dbAdmin
    .select({ burningManBefore: applications.burningManBefore })
    .from(applications)
    .where(and(eq(applications.userId, profileId), eq(applications.status, "approved"), eq(applications.orgId, orgId)))
    .limit(1);

  const isVirginBurner = application[0]?.burningManBefore === false;

  // Fetch user's role for admin meeting filtering
  const profileRow = await dbAdmin
    .select({ role: profiles.role })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  const isAdmin = profileRow[0]?.role === "admin" || profileRow[0]?.role === "super_admin";

  // Build meeting data and filter by target group
  const meetingsData = meetingsRows
    .filter((m) => {
      if (m.targetGroup === "all_members") return true;
      if (m.targetGroup === "virgin_burners") return isVirginBurner;
      if (m.targetGroup === "admins") return isAdmin;
      return true;
    })
    .map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      is_mandatory: m.isMandatory,
      target_group: m.targetGroup,
      date_options: optionsByMeeting.get(m.id) ?? [],
    }));

  // Split into upcoming (has future date options) and past
  const now = new Date();
  const upcoming = meetingsData.filter((m) => m.date_options.some((opt) => new Date(opt.starts_at) >= now));
  const past = meetingsData.filter((m) => m.date_options.every((opt) => new Date(opt.starts_at) < now));

  return (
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
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
