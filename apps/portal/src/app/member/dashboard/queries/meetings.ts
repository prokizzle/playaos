import { dbAdmin } from "@playa-os/db/client";
import { meetingDateOptions, meetingRsvps, meetings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import type { MeetingRow } from "../selectors/upcoming-meetings";

/**
 * Flat join of `meetings ⋈ meeting_date_options` for the active year.
 * The selector collapses the rows into per-meeting records.
 */
export async function fetchUpcomingMeetingRows(orgId: string, year: number, limit = 25): Promise<MeetingRow[]> {
  return await dbAdmin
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
    .limit(limit);
}

/**
 * IDs of meetings this member has RSVPed to (any year — RSVP doesn't carry
 * year directly).
 */
export async function fetchRsvpedMeetingIds(userId: string, orgId: string): Promise<Set<string>> {
  const rows = await dbAdmin.query.meetingRsvps.findMany({
    where: and(eq(meetingRsvps.userId, userId), eq(meetingRsvps.orgId, orgId)),
    columns: { meetingId: true },
  });
  return new Set(rows.map((r) => r.meetingId));
}
