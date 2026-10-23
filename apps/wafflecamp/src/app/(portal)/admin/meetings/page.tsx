import { redirect } from "next/navigation";

import { Calendar, CalendarCheck, Users } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { createMeeting, deleteMeeting } from "./actions";
import { MeetingCard } from "./meeting-card";
import { MeetingForm } from "./meeting-form";

export const metadata: Metadata = {
  title: "Meetings | Admin",
  description: "Schedule camp meetings and view RSVPs",
};

export default async function AdminMeetingsPage() {
  const currentYear = new Date().getFullYear();

  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Meetings read through the facade (PLA-1189); create/delete stay on Supabase.
  const meetings = await getPlayaos(memberToken).meetings.listMeetings({ year: currentYear });

  const totalMeetings = meetings.length;
  const mandatoryCount = meetings.filter((m) => m.is_mandatory).length;
  const totalRsvps = meetings.reduce((sum, m) => sum + m.date_options.reduce((s, opt) => s + opt.rsvps.length, 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader title={`Meetings ${currentYear}`} subtitle="Schedule meetings and track RSVPs" />
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              <span className="text-base-content/60 text-sm">Total Meetings</span>
            </div>
            <p className="font-bold text-2xl">{totalMeetings}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-5 w-5 text-error" />
              <span className="text-base-content/60 text-sm">Mandatory</span>
            </div>
            <p className="font-bold text-2xl">{mandatoryCount}</p>
          </div>
        </div>

        <div className="card bg-base-200">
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
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Calendar className="h-5 w-5 text-primary" />
          Scheduled Meetings
        </h2>

        {meetings.length > 0 ? (
          <div className="space-y-4">
            {meetings.map((meeting) => (
              <MeetingCard key={meeting.id} meeting={meeting} actions={{ deleteMeeting }} />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border py-12 text-center text-base-content/60">
            <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No meetings scheduled yet.</p>
            <p className="text-sm">Use the form above to create one.</p>
          </div>
        )}
      </section>
    </div>
  );
}
