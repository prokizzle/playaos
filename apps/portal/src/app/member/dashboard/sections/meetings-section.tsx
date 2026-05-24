import { db } from "@playa-os/db/client";
import { meetingDateOptions, meetingRsvps, meetings, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { UpcomingMeetingsWidget } from "@/components/dashboard/upcoming-meetings-widget";

export async function MeetingsSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const [profile, upcomingMeetingsRaw, myMeetingRsvps] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { role: true },
      }),
      db
        .select({
          id: meetings.id,
          title: meetings.title,
          isMandatory: meetings.isMandatory,
          targetGroup: meetings.targetGroup,
          startsAt: meetingDateOptions.startsAt,
        })
        .from(meetings)
        .leftJoin(meetingDateOptions, eq(meetings.id, meetingDateOptions.meetingId))
        .where(and(eq(meetings.year, year), eq(meetings.isActive, true), eq(meetings.orgId, orgId)))
        .limit(25),
      db.query.meetingRsvps.findMany({
        where: and(eq(meetingRsvps.userId, profileId), eq(meetingRsvps.orgId, orgId)),
        columns: { meetingId: true },
      }),
    ]);

    const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";
    const rsvpedMeetingIds = new Set(myMeetingRsvps.map((r) => r.meetingId));
    const now = new Date();

    const meetingMap = new Map<
      string,
      { id: string; title: string; isMandatory: boolean; targetGroup: string; startsAts: string[] }
    >();
    for (const row of upcomingMeetingsRaw ?? []) {
      if (!meetingMap.has(row.id)) {
        meetingMap.set(row.id, {
          id: row.id,
          title: row.title,
          isMandatory: row.isMandatory,
          targetGroup: row.targetGroup,
          startsAts: [],
        });
      }
      if (row.startsAt) {
        meetingMap.get(row.id)?.startsAts.push(row.startsAt);
      }
    }

    const upcomingMeetings = Array.from(meetingMap.values())
      .filter((m) => m.startsAts.some((s) => new Date(s) >= now))
      .filter((m) => {
        if (m.targetGroup === "all_members") return true;
        if (m.targetGroup === "admins") return isAdmin;
        return true;
      })
      .map((m) => ({
        id: m.id,
        title: m.title,
        is_mandatory: m.isMandatory,
        earliest_date: m.startsAts.sort()[0] ?? "",
        has_rsvped: rsvpedMeetingIds.has(m.id),
      }))
      .slice(0, 3);

    return <UpcomingMeetingsWidget meetings={upcomingMeetings} />;
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.meetings" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
