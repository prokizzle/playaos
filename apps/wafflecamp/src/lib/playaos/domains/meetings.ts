import type { Meeting as ApiMeeting, PlayaOSClient } from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
import { createClient } from "@/lib/supabase/server";

import type { EventSelectionScope } from "../event-selection";
import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Admin meeting rows. The `/admin/meetings` page and its `MeetingCard` already
 * consume the legacy snake_case shape, so the facade's normalized shape matches
 * it — the swap must not rewrite the page (PLA-1189).
 */
export interface MeetingRsvpRow {
  id: string;
  user: { id: string; name: string | null };
}

export interface MeetingDateOptionRow {
  id: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  rsvps: MeetingRsvpRow[];
}

export interface MeetingRow {
  id: string;
  title: string;
  description: string | null;
  is_mandatory: boolean;
  target_group: string;
  created_at: string;
  date_options: MeetingDateOptionRow[];
}

export interface MeetingCreateInput {
  title: string;
  description: string | null;
  isMandatory: boolean;
  targetGroup: "all_members" | "admins" | "virgin_burners";
  dateOptions: Array<{ starts_at: string; ends_at?: string; location?: string }>;
}

export interface MeetingsDomain {
  create(input: MeetingCreateInput, actorId: string): Promise<string>;
  archive(meetingId: string): Promise<void>;
  rsvp(meetingId: string, dateOptionId: string, memberId: string): Promise<void>;
  cancelRsvp(meetingId: string, memberId: string): Promise<void>;
  /**
   * Active meetings for a camp year or a selected event (ADR-132), newest-created first. `GET /meetings`
   * with no scope lists every active meeting, so there is no scope-less form here.
   */
  listMeetings(input: { year: number } | EventSelectionScope): Promise<MeetingRow[]>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

function fromApiMeeting(row: ApiMeeting): MeetingRow {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    is_mandatory: row.isMandatory,
    target_group: row.targetGroup,
    created_at: row.createdAt,
    date_options: row.dateOptions.map((option) => ({
      id: option.id,
      starts_at: option.startsAt,
      ends_at: option.endsAt,
      location: option.location,
      rsvps: option.rsvps.map((rsvp) => ({
        id: rsvp.id,
        // The API's `user` is null when the profile join misses; the card renders
        // `user.name`, so fall back to the id + "Unknown".
        user: { id: rsvp.user?.id ?? rsvp.userId, name: rsvp.user?.name ?? "Unknown" },
      })),
    })),
  };
}

/** PlayaOS over REST: `GET /meetings` (PLA-1354/1355). */
function playaosMeetings(getClient: () => PlayaOSClient): MeetingsDomain {
  return {
    async create(input) {
      const meeting = await getClient().meetings.create({
        title: input.title,
        description: input.description,
        isMandatory: input.isMandatory,
        targetGroup: input.targetGroup,
        dateOptions: input.dateOptions.map((option) => ({
          startsAt: option.starts_at,
          endsAt: option.ends_at || null,
          location: option.location || null,
        })),
        notifyMembers: true,
      });
      return meeting.id;
    },
    async archive(meetingId) {
      await getClient().meetings.archive(meetingId);
    },
    async rsvp(meetingId, dateOptionId) {
      await getClient().meetings.rsvp(meetingId, { dateOptionId });
    },
    async cancelRsvp(meetingId) {
      await getClient().meetings.cancelRsvp(meetingId);
    },
    async listMeetings(scope) {
      const client = getClient();
      const rows: ApiMeeting[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await client.meetings.list({ ...scope, limit: PAGE_LIMIT, cursor });
        rows.push(...result.data);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return rows.map(fromApiMeeting);
    },
  };
}

/** Legacy: the page's Supabase read, moved behind the operation. */
function legacyMeetings(): MeetingsDomain {
  return {
    async create(input, actorId) {
      const { createLegacyMeeting } = await import("./meetings-legacy-create");
      return createLegacyMeeting(input, actorId);
    },
    async archive(meetingId) {
      const supabase = await createClient();
      const { error } = await supabase.from("meetings").update({ is_active: false }).eq("id", meetingId);
      if (error) throw new ActionError(error.message, "DATABASE");
    },
    async rsvp(meetingId, dateOptionId, memberId) {
      const supabase = await createClient();
      const { error } = await supabase
        .from("meeting_rsvps")
        .upsert(
          { meeting_id: meetingId, date_option_id: dateOptionId, user_id: memberId },
          { onConflict: "meeting_id,user_id" },
        );
      if (error) throw new ActionError(error.message, "DATABASE");
    },
    async cancelRsvp(meetingId, memberId) {
      const supabase = await createClient();
      const { error } = await supabase
        .from("meeting_rsvps")
        .delete()
        .eq("meeting_id", meetingId)
        .eq("user_id", memberId);
      if (error) throw new ActionError(error.message, "DATABASE");
    },
    async listMeetings(scope) {
      // The legacy table has no events; only the PlayaOS backend reads a selected event.
      if (scope.year === undefined) throw new Error("Event-scoped meetings require the PlayaOS backend");
      const year = scope.year;
      const supabase = await createClient();
      const { data } = await supabase
        .from("meetings")
        .select(
          `
          *,
          date_options:meeting_date_options!meeting_date_options_meeting_id_fkey(
            id,
            starts_at,
            ends_at,
            location,
            rsvps:meeting_rsvps!meeting_rsvps_date_option_id_fkey(
              id,
              user:profiles(id, name)
            )
          )
        `,
        )
        .eq("year", year)
        .eq("is_active", true)
        .order("created_at", { ascending: false });

      return (data ?? []).map((meeting) => ({
        ...meeting,
        date_options: (meeting.date_options ?? []).map((option) => ({
          ...option,
          rsvps: (option.rsvps ?? []).map((rsvp) => ({
            ...rsvp,
            user: { ...rsvp.user, name: rsvp.user?.name ?? "Unknown" },
          })),
        })),
      })) as unknown as MeetingRow[];
    },
  };
}

export function buildMeetingsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("meetings"),
): MeetingsDomain {
  return backend === "playaos" ? playaosMeetings(getClient) : legacyMeetings();
}
