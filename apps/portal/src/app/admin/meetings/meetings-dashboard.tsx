import type { JSX } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Card } from "@playaos/ui-kit";
import { Calendar, CalendarCheck, Users } from "lucide-react";

import { deleteMeeting } from "./actions";
import { loadAdminMeetings, type MeetingsScope, summarizeMeetings } from "./load-meetings";
import { MeetingCard } from "./meeting-card";

export function MeetingsDashboardFallback(): JSX.Element {
  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-3">
        {["Total Meetings", "Mandatory", "Total RSVPs"].map((label) => (
          <div key={label} className="card bg-base-100 shadow">
            <div className="card-body">
              <span className="text-base-content/60 text-sm">{label}</span>
              <p className="font-bold text-2xl">…</p>
            </div>
          </div>
        ))}
      </div>
      <Card title="Scheduled Meetings">
        <p className="text-base-content/60 text-sm">Loading scheduled meetings…</p>
      </Card>
    </div>
  );
}

export async function MeetingsDashboard({
  orgId,
  scope,
}: {
  orgId: string;
  scope: MeetingsScope;
}): Promise<JSX.Element> {
  let meetingsList: Awaited<ReturnType<typeof loadAdminMeetings>>;
  try {
    meetingsList = await loadAdminMeetings(orgId, scope);
  } catch (error) {
    logError(error, { action: "admin.meetings.dashboard" });
    return (
      <div role="alert" className="alert alert-error">
        <span>Unable to load scheduled meetings. You can still create one with the form above.</span>
      </div>
    );
  }

  const { totalMeetings, mandatoryCount, totalRsvps } = summarizeMeetings(meetingsList);

  return (
    <div className="space-y-8">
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
