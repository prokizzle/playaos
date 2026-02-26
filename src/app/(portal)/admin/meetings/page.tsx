import { Calendar, CalendarCheck, Users } from "lucide-react";
import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";

import { MeetingCard } from "./meeting-card";
import { MeetingForm } from "./meeting-form";

export const metadata: Metadata = {
  title: "Meetings | Admin",
  description: "Schedule camp meetings and view RSVPs",
};

export default async function AdminMeetingsPage() {
  const supabase = await createClient();
  const currentYear = new Date().getFullYear();

  const { data: meetingsRaw } = await supabase
    .from("meetings")
    .select(
      `
      *,
      date_options:meeting_date_options(
        id,
        starts_at,
        ends_at,
        location,
        rsvps:meeting_rsvps(
          id,
          user:profiles(id, name)
        )
      )
    `,
    )
    .eq("year", currentYear)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  const meetings = (meetingsRaw ?? []).map((m) => ({
    ...m,
    date_options: m.date_options.map((opt) => ({
      ...opt,
      rsvps: opt.rsvps.map((r) => ({
        ...r,
        user: { ...r.user, name: (r.user as { name: string | null }).name ?? "Unknown" },
      })),
    })),
  }));

  const totalMeetings = meetings.length;
  const mandatoryCount = meetings.filter((m) => m.is_mandatory).length;
  const totalRsvps = meetings.reduce((sum, m) => sum + m.date_options.reduce((s, opt) => s + opt.rsvps.length, 0), 0);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings {currentYear}
        </h1>
        <p className="mt-1 text-base-content/60">Schedule meetings and track RSVPs</p>
      </div>

      {/* Stats Cards */}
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

      {/* Create Meeting Form */}
      <MeetingForm />

      {/* Meeting Cards */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Calendar className="h-5 w-5 text-primary" />
          Scheduled Meetings
        </h2>

        {meetings.length > 0 ? (
          <div className="space-y-4">
            {meetings.map((meeting) => (
              <MeetingCard key={meeting.id} meeting={meeting} />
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
