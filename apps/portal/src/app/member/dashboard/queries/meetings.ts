import { dbAdmin } from "@playa-os/db/client";
import { meetingDateOptions, meetingRsvps, meetings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { meetingScopeCondition } from "@/app/member/meetings/meeting-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import type { MeetingRow } from "../selectors/upcoming-meetings";

/**
 * Flat join of `meetings ⋈ meeting_date_options` for the rendered scope, using the member meetings
 * page's rule (`meetingScopeCondition`). The selector collapses the rows into per-meeting records.
 */
export async function fetchUpcomingMeetingRows(
  orgId: string,
  scope: RenderableEventScope,
  limit = 25,
): Promise<MeetingRow[]> {
  return await dbAdmin
    .select({
      id: meetings.id,
      title: meetings.title,
      isMandatory: meetings.isMandatory,
      targetGroup: meetings.targetGroup,
      startsAt: meetingDateOptions.startsAt,
    })
    .from(meetings)
    .leftJoin(
      meetingDateOptions,
      and(eq(meetings.id, meetingDateOptions.meetingId), eq(meetingDateOptions.orgId, orgId)),
    )
    .where(and(eq(meetings.isActive, true), eq(meetings.orgId, orgId), meetingScopeCondition(orgId, scope)))
    .limit(limit);
}

/**
 * IDs of meetings this member has RSVPed to (any scope — the caller intersects them with the
 * scoped meetings).
 */
export async function fetchRsvpedMeetingIds(userId: string, orgId: string): Promise<Set<string>> {
  const rows = await dbAdmin.query.meetingRsvps.findMany({
    where: and(eq(meetingRsvps.userId, userId), eq(meetingRsvps.orgId, orgId)),
    columns: { meetingId: true },
  });
  return new Set(rows.map((r) => r.meetingId));
}
