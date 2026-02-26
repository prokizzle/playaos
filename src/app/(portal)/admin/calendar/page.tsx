import Link from "next/link";

import { addDays } from "date-fns";
import { Calendar, ExternalLink, Settings } from "lucide-react";
import type { Metadata } from "next";

import { listCalendars, listEvents } from "@/lib/google/calendar";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";
import { hasAllScopes } from "@/lib/google/scopes";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { CalendarEventList } from "./calendar-event-list";
import { CreateEventForm } from "./create-event-form";
import { SyncPanel } from "./sync-panel";

export const metadata: Metadata = {
  title: "Calendar | Admin",
  description: "Manage camp events on Google Calendar",
};

interface PageProps {
  searchParams: Promise<{ cal?: string }>;
}

export default async function AdminCalendarPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const serviceClient = createServiceClient();
  const connected = await hasAllScopes(serviceClient, user.id, GOOGLE_CALENDAR_SCOPES);

  if (!connected) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <Calendar className="h-6 w-6 text-primary" />
            Calendar
          </h1>
          <p className="mt-1 text-base-content/60">Manage camp events on Google Calendar</p>
        </div>

        <div className="rounded-lg border py-12 text-center">
          <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">Google Calendar is not connected.</p>
          <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
            <ExternalLink className="h-4 w-4" />
            Connect in Settings
          </Link>
        </div>
      </div>
    );
  }

  const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);
  const calendars = await listCalendars(accessToken);

  // Use selected calendar or fall back to primary
  const selectedCalId = params.cal ?? calendars.find((c) => c.primary)?.id ?? calendars[0]?.id;

  let events: Awaited<ReturnType<typeof listEvents>> = [];
  if (selectedCalId) {
    events = await listEvents(accessToken, selectedCalId, new Date(), addDays(new Date(), 30));
  }

  // Compute stats
  const birthdayCount = events.filter((e) => e.summary.startsWith("🎂")).length;
  const travelCount = events.filter((e) => e.summary.startsWith("🚗") || e.summary.startsWith("👋")).length;

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <Calendar className="h-6 w-6 text-primary" />
            Calendar
          </h1>
          <p className="mt-1 text-base-content/60">Manage camp events on Google Calendar</p>
        </div>
        <Link href="/admin/settings/google-data" className="btn btn-ghost btn-sm">
          <Settings className="h-4 w-4" />
          Data Management
        </Link>
      </div>

      {/* Stats Summary */}
      {events.length > 0 && (
        <div className="stats border shadow">
          <div className="stat">
            <div className="stat-title">Events (30 days)</div>
            <div className="stat-value text-primary">{events.length}</div>
          </div>
          <div className="stat">
            <div className="stat-title">Synced Birthdays</div>
            <div className="stat-value text-secondary">{birthdayCount}</div>
          </div>
          <div className="stat">
            <div className="stat-title">Synced Travel</div>
            <div className="stat-value text-accent">{travelCount}</div>
          </div>
        </div>
      )}

      {/* Calendar Selector */}
      {calendars.length > 1 && (
        <fieldset className="fieldset max-w-sm">
          <label className="fieldset-legend" htmlFor="cal-select">
            Calendar
          </label>
          <form>
            <select id="cal-select" name="cal" className="select select-bordered w-full" defaultValue={selectedCalId}>
              {calendars.map((cal) => (
                <option key={cal.id} value={cal.id}>
                  {cal.summary}
                  {cal.primary ? " (Primary)" : ""}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-ghost btn-sm mt-2">
              Switch
            </button>
          </form>
        </fieldset>
      )}

      {selectedCalId && (
        <>
          {/* Create + Sync */}
          <div className="grid gap-6 lg:grid-cols-2">
            <CreateEventForm calendarId={selectedCalId} />
            <SyncPanel calendarId={selectedCalId} />
          </div>

          {/* Event List */}
          <section>
            <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
              <Calendar className="h-5 w-5 text-primary" />
              Upcoming Events (30 days)
            </h2>
            <CalendarEventList calendarId={selectedCalId} initialEvents={events} />
          </section>
        </>
      )}
    </div>
  );
}
