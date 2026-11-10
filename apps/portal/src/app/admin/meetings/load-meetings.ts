import { meetingScopeCondition } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { meetingDateOptions, meetingRsvps, meetings, profiles } from "@playa-os/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";

export interface MeetingRsvpView {
  id: string;
  user: { id: string; name: string | null };
}

export interface MeetingDateOptionView {
  id: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  rsvps: MeetingRsvpView[];
}

export interface AdminMeetingView {
  id: string;
  title: string;
  description: string | null;
  isMandatory: boolean;
  targetGroup: string;
  date_options: MeetingDateOptionView[];
}

export function summarizeMeetings(meetingsList: AdminMeetingView[]): {
  totalMeetings: number;
  mandatoryCount: number;
  totalRsvps: number;
} {
  return {
    totalMeetings: meetingsList.length,
    mandatoryCount: meetingsList.filter((m) => m.isMandatory).length,
    totalRsvps: meetingsList.reduce((sum, m) => sum + m.date_options.reduce((s, opt) => s + opt.rsvps.length, 0), 0),
  };
}

/** Which meetings a page shows: one event's (with its migrated legacy year), or the annual year's event-less meetings (ADR-132). */
export interface MeetingsScope {
  year: number;
  eventId: string | null;
}

export async function loadAdminMeetings(orgId: string, scope: MeetingsScope): Promise<AdminMeetingView[]> {
  // The shared rule (playa-0i3qp.11.22): an event also lists the legacy meetings of the camp year it
  // was migrated from, never another same-year event's.
  const scopeCondition = meetingScopeCondition(
    orgId,
    scope.eventId ? { kind: "event", eventId: scope.eventId } : { kind: "annual", year: scope.year },
  );
  const meetingsRows = await dbAdmin
    .select({
      id: meetings.id,
      title: meetings.title,
      description: meetings.description,
      isMandatory: meetings.isMandatory,
      targetGroup: meetings.targetGroup,
    })
    .from(meetings)
    .where(and(scopeCondition, eq(meetings.isActive, true), eq(meetings.orgId, orgId)))
    .orderBy(desc(meetings.createdAt));

  const meetingIds = meetingsRows.map((m) => m.id);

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
          .where(and(eq(meetingDateOptions.orgId, orgId), inArray(meetingDateOptions.meetingId, meetingIds)))
      : [];

  const dateOptionIds = dateOptionsRows.map((o) => o.id);

  const rsvpRows =
    dateOptionIds.length > 0
      ? await dbAdmin
          .select({
            id: meetingRsvps.id,
            dateOptionId: meetingRsvps.dateOptionId,
            userId: meetingRsvps.userId,
            userName: profiles.name,
          })
          .from(meetingRsvps)
          .leftJoin(profiles, and(eq(meetingRsvps.userId, profiles.id), eq(profiles.orgId, orgId)))
          .where(and(eq(meetingRsvps.orgId, orgId), inArray(meetingRsvps.dateOptionId, dateOptionIds)))
      : [];

  const rsvpsByOption = new Map<string, MeetingRsvpView[]>();
  for (const r of rsvpRows) {
    const list = rsvpsByOption.get(r.dateOptionId) ?? [];
    list.push({ id: r.id, user: { id: r.userId, name: r.userName } });
    rsvpsByOption.set(r.dateOptionId, list);
  }

  const optionsByMeeting = new Map<string, MeetingDateOptionView[]>();
  for (const opt of dateOptionsRows) {
    const list = optionsByMeeting.get(opt.meetingId) ?? [];
    list.push({
      id: opt.id,
      starts_at: opt.startsAt,
      ends_at: opt.endsAt ?? null,
      location: opt.location ?? null,
      rsvps: rsvpsByOption.get(opt.id) ?? [],
    });
    optionsByMeeting.set(opt.meetingId, list);
  }

  return meetingsRows.map((m) => ({
    ...m,
    date_options: optionsByMeeting.get(m.id) ?? [],
  }));
}
