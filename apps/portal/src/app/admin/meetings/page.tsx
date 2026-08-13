import { dbAdmin } from "@playa-os/db/client";
import { meetingDateOptions, meetingRsvps, meetings, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Card } from "@playaos/ui-kit";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Calendar, CalendarCheck, Users } from "lucide-react";
import type { Metadata } from "next";

import { createMeeting, deleteMeeting } from "./actions";
import { MeetingCard } from "./meeting-card";
import { MeetingForm } from "./meeting-form";

export const metadata: Metadata = {
  title: "Meetings | Admin",
  description: "Schedule camp meetings and view RSVPs",
};

export default async function AdminMeetingsPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-8">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings
        </h1>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable meetings.</p>
        </Card>
      </div>
    );
  }
  const currentYear = activeYear.year;

  const meetingsRows = await dbAdmin
    .select({
      id: meetings.id,
      title: meetings.title,
      description: meetings.description,
      isMandatory: meetings.isMandatory,
      targetGroup: meetings.targetGroup,
      createdAt: meetings.createdAt,
    })
    .from(meetings)
    .where(and(eq(meetings.year, currentYear), eq(meetings.isActive, true), eq(meetings.orgId, orgId)))
    .orderBy(desc(meetings.createdAt));

  const meetingIds = meetingsRows.map((m) => m.id);

  // V1: scope date-options query to orgId so a cross-tenant meetingId
  // could not leak date rows.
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

  // V1: scope RSVP JOIN to orgId so cross-tenant profile rows cannot leak names.
  const rsvpRows =
    dateOptionIds.length > 0
      ? await dbAdmin
          .select({
            id: meetingRsvps.id,
            dateOptionId: meetingRsvps.dateOptionId,
            meetingId: meetingRsvps.meetingId,
            userId: meetingRsvps.userId,
            userName: profiles.name,
          })
          .from(meetingRsvps)
          .leftJoin(profiles, and(eq(meetingRsvps.userId, profiles.id), eq(profiles.orgId, orgId)))
          .where(and(eq(meetingRsvps.orgId, orgId), inArray(meetingRsvps.dateOptionId, dateOptionIds)))
      : [];

  const rsvpsByOption = new Map<string, Array<{ id: string; user: { id: string; name: string | null } }>>();
  for (const r of rsvpRows) {
    const list = rsvpsByOption.get(r.dateOptionId) ?? [];
    list.push({ id: r.id, user: { id: r.userId, name: r.userName } });
    rsvpsByOption.set(r.dateOptionId, list);
  }

  const optionsByMeeting = new Map<
    string,
    Array<{
      id: string;
      starts_at: string;
      ends_at: string | null;
      location: string | null;
      rsvps: Array<{ id: string; user: { id: string; name: string | null } }>;
    }>
  >();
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

  const meetingsList = meetingsRows.map((m) => ({
    ...m,
    date_options: optionsByMeeting.get(m.id) ?? [],
  }));

  const totalMeetings = meetingsList.length;
  const mandatoryCount = meetingsList.filter((m) => m.isMandatory).length;
  const totalRsvps = meetingsList.reduce(
    (sum, m) => sum + m.date_options.reduce((s, opt) => s + opt.rsvps.length, 0),
    0,
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings {currentYear}
        </h1>
        <p className="mt-1 text-base-content/60">Schedule meetings and track RSVPs</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              <span className="text-base-content/60 text-sm">Total Meetings</span>
            </div>
            <p className="font-bold text-2xl">{totalMeetings}</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-5 w-5 text-error" />
              <span className="text-base-content/60 text-sm">Mandatory</span>
            </div>
            <p className="font-bold text-2xl">{mandatoryCount}</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-success" />
              <span className="text-base-content/60 text-sm">Total RSVPs</span>
            </div>
            <p className="font-bold text-2xl">{totalRsvps}</p>
          </div>
        </div>
      </div>

      <MeetingForm actions={{ createMeeting }} />

      <Card title="Scheduled Meetings">
        {meetingsList.length > 0 ? (
          <div className="space-y-4">
            {meetingsList.map((meeting) => (
              <MeetingCard key={meeting.id} meeting={meeting} actions={{ deleteMeeting }} />
            ))}
          </div>
        ) : (
          <div className="py-12 text-center text-base-content/60">
            <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No meetings scheduled yet.</p>
            <p className="text-sm">Use the form above to create one.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
