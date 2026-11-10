import type { DbSchema } from "@playa-os/db/client";
import { meetingDateOptions, meetings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertEventWritable } from "../org/event-writable";
import { getActiveYear } from "../queries/active-year";
import { lockMeetingWriter } from "./write-locks";

type Db = PostgresJsDatabase<DbSchema>;

export const MEETING_TARGET_GROUPS = ["all_members", "admins", "virgin_burners"] as const;
export type MeetingTargetGroup = (typeof MEETING_TARGET_GROUPS)[number];

export interface CreateMeetingDateOption {
  startsAt: string;
  endsAt?: string | null;
  location?: string | null;
}

export interface CreateMeetingInput {
  title: string;
  description?: string | null;
  isMandatory: boolean;
  targetGroup: MeetingTargetGroup;
  dateOptions: CreateMeetingDateOption[];
}

export type MeetingWriteErrorCode = "validation" | "conflict" | "not_found";

function validateDateOptions(dateOptions: CreateMeetingDateOption[]): string | null {
  for (const option of dateOptions) {
    if (!option.startsAt || Number.isNaN(Date.parse(option.startsAt))) return "startsAt must be a valid date";
    if (option.endsAt) {
      if (Number.isNaN(Date.parse(option.endsAt))) return "endsAt must be a valid date";
      if (Date.parse(option.endsAt) <= Date.parse(option.startsAt)) return "endsAt must be after startsAt";
    }
  }
  return null;
}

/** Resolved scope for a new meeting (ADR-132). With `eventId` the meeting belongs to that event. */
export interface MeetingWriteScope {
  year: number;
  eventId?: string;
}

/**
 * Create a camp meeting + its date options (PLA-1266, gap G11). The year comes from `scope`, which
 * the caller resolves through the event-scope rule, or else the org's active camp year; never the
 * server clock.
 */
export async function createMeeting(input: {
  db: Db;
  orgId: string;
  profileId: string;
  data: CreateMeetingInput;
  scope?: MeetingWriteScope;
}): Promise<{ ok: true; value: { id: string } } | { ok: false; code: MeetingWriteErrorCode; error: string }> {
  const { db, orgId, profileId, data, scope } = input;
  const title = data.title?.trim();
  if (!title) return { ok: false, code: "validation", error: "Title is required" };
  const dateError = validateDateOptions(data.dateOptions);
  if (dateError) return { ok: false, code: "validation", error: dateError };

  const activeYear = scope ?? (await getActiveYear(orgId));
  if (!activeYear) {
    return {
      ok: false,
      code: "conflict",
      error: "No active camp year — set one in Bookkeeping before scheduling meetings",
    };
  }

  const id = await db.transaction(async (tx) => {
    // ADR-132: an archived event takes no new meeting. Lock order (event-row-lock-order.md): org KEY
    // SHARE and the creator's profile KEY SHARE (the insert's foreign keys), then the event SHARE.
    await lockMeetingWriter(tx, orgId, profileId);
    await assertEventWritable(tx, orgId, scope?.eventId ?? null);
    const [meeting] = await tx
      .insert(meetings)
      .values({
        title,
        description: data.description || null,
        isMandatory: data.isMandatory,
        targetGroup: data.targetGroup,
        createdBy: profileId,
        year: activeYear.year,
        eventId: scope?.eventId ?? null,
        orgId,
      })
      .returning({ id: meetings.id });
    if (!meeting) throw new Error("Failed to create meeting");

    if (data.dateOptions.length > 0) {
      await tx.insert(meetingDateOptions).values(
        data.dateOptions.map((option) => ({
          meetingId: meeting.id,
          startsAt: option.startsAt,
          endsAt: option.endsAt || null,
          location: option.location || null,
          orgId,
        })),
      );
    }
    return meeting.id;
  });

  return { ok: true, value: { id } };
}

/**
 * Soft-delete a meeting (sets is_active = false). The meeting row, then its event FOR SHARE, are
 * held to commit, so an archived event's meeting is refused (EventReadOnlyError, ADR-132) and an
 * archive in flight waits for this write.
 */
export async function deactivateMeeting(input: {
  db: Db;
  orgId: string;
  meetingId: string;
}): Promise<{ ok: true; value: { id: string } } | { ok: false; code: MeetingWriteErrorCode; error: string }> {
  const { db, orgId, meetingId } = input;
  const found = await db.transaction(async (tx) => {
    const [meeting] = await tx
      .select({ id: meetings.id, eventId: meetings.eventId })
      .from(meetings)
      .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
      .limit(1)
      .for("no key update");
    if (!meeting) return false;
    await assertEventWritable(tx, orgId, meeting.eventId);
    await tx
      .update(meetings)
      .set({ isActive: false })
      .where(and(eq(meetings.id, meeting.id), eq(meetings.orgId, orgId)));
    return true;
  });
  if (!found) return { ok: false, code: "not_found", error: "Meeting not found" };
  return { ok: true, value: { id: meetingId } };
}
