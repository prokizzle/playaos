import Link from "next/link";

import { and, eq } from "drizzle-orm";
import { AlertTriangle } from "lucide-react";

import { UpcomingMeetingsWidget } from "@/components/dashboard/upcoming-meetings-widget";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { meetingDateOptions, meetingRsvps, meetings, profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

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

    const mandatoryMeetingsWithoutRsvp = upcomingMeetings.filter((m) => m.is_mandatory && !m.has_rsvped);

    return (
      <>
        {mandatoryMeetingsWithoutRsvp.length > 0 && (
          <div className="alert alert-warning">
            <AlertTriangle className="h-5 w-5" />
            <div>
              <p className="font-medium">
                You have {mandatoryMeetingsWithoutRsvp.length} mandatory meeting
                {mandatoryMeetingsWithoutRsvp.length > 1 ? "s" : ""} that need your RSVP
              </p>
              <Link href="/member/meetings" className="link text-sm">
                RSVP now
              </Link>
            </div>
          </div>
        )}
        <UpcomingMeetingsWidget meetings={upcomingMeetings} />
      </>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.meetings" });
    return null;
  }
}
