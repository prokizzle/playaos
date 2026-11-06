import { and, desc, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { meetingDateOptions, meetingRsvps, meetings } from "../schema/meetings";
import { profiles } from "../schema/profiles";
import { eventOrSharedYearRows } from "./event-scope-rows";

type MeetingFilters = {
  /** Filter by camp year. With `eventId`, the year whose unscoped meetings the event also shows. */
  year?: number;
  /** Filter to one canonical event (ADR-132): its meetings plus `year`'s unscoped ones. */
  eventId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

const dateOptionColumns = { id: true, startsAt: true, endsAt: true, location: true } as const;

/** List meetings (with date options + RSVPs), scoped to org. */
export async function listMeetings(orgId: string, filters: MeetingFilters = {}) {
  const conditions: SQL[] = [eq(meetings.orgId, orgId), eq(meetings.isActive, true)];

  if (filters.eventId !== undefined) conditions.push(eventOrSharedYearRows(meetings, filters.eventId, filters.year));
  else if (filters.year !== undefined) conditions.push(eq(meetings.year, filters.year));

  return dbAdmin.query.meetings.findMany({
    where: and(...conditions),
    with: {
      meetingDateOptions: {
        where: eq(meetingDateOptions.orgId, orgId),
        columns: dateOptionColumns,
        with: {
          meetingRsvps: {
            where: eq(meetingRsvps.orgId, orgId),
            columns: { id: true, userId: true },
            with: { profile: { where: eq(profiles.orgId, orgId), columns: { id: true, name: true } } },
          },
        },
      },
    },
    orderBy: [desc(meetings.createdAt), desc(meetings.id)],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single meeting by ID, including date options + RSVPs, scoped to org. */
export async function getMeetingById(id: string, orgId: string) {
  return dbAdmin.query.meetings.findFirst({
    where: and(eq(meetings.id, id), eq(meetings.orgId, orgId), eq(meetings.isActive, true)),
    with: {
      meetingDateOptions: {
        where: eq(meetingDateOptions.orgId, orgId),
        columns: dateOptionColumns,
        with: {
          meetingRsvps: {
            where: eq(meetingRsvps.orgId, orgId),
            columns: { id: true, userId: true },
            with: { profile: { where: eq(profiles.orgId, orgId), columns: { id: true, name: true } } },
          },
        },
      },
    },
  });
}
