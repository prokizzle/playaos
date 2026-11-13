import { and, desc, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { meetingDateOptions, meetingRsvps, meetings } from "../schema/meetings";
import { profiles } from "../schema/profiles";
import { excludeDraftEventRows } from "./annual-rows";
import { type MeetingScope, meetingScopeCondition } from "./meeting-scope";

type MeetingFilters = {
  /** One event's or one annual year's meetings, by `meetingScopeCondition`. Omitted: every active meeting. */
  scope?: MeetingScope;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

const dateOptionColumns = { id: true, startsAt: true, endsAt: true, location: true } as const;

/** List meetings (with date options + RSVPs), scoped to org. */
export async function listMeetings(orgId: string, filters: MeetingFilters = {}) {
  const conditions: SQL[] = [eq(meetings.orgId, orgId), eq(meetings.isActive, true)];

  if (filters.scope) conditions.push(meetingScopeCondition(orgId, filters.scope));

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

/**
 * Get a single meeting by ID, including date options + RSVPs, scoped to org. With `hideDraftEvents` a
 * draft event's meeting is not found, as an unknown id is (ADR-128, playa-0i3qp.11.138).
 */
export async function getMeetingById(id: string, orgId: string, options: { hideDraftEvents?: boolean } = {}) {
  return dbAdmin.query.meetings.findFirst({
    where: and(
      eq(meetings.id, id),
      eq(meetings.orgId, orgId),
      eq(meetings.isActive, true),
      options.hideDraftEvents ? excludeDraftEventRows(meetings, orgId) : undefined,
    ),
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
