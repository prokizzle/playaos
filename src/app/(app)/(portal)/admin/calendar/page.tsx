import Link from "next/link";

import { addDays } from "date-fns";
import { Calendar, ExternalLink } from "lucide-react";
import type { Metadata } from "next";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { listCalendars, listEvents } from "@/lib/google/calendar";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";
import { hasAllScopes } from "@/lib/google/scopes";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";

import { CalendarEventList } from "./calendar-event-list";
import { CreateEventForm } from "./create-event-form";
import { getCalendarEventKind } from "./event-kinds";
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
  const { userId } = await requireOrgContext();

  const connected = await hasAllScopes(userId, GOOGLE_CALENDAR_SCOPES);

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

        <SectionCard>
          <div className="py-8 text-center">
            <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">Google Calendar is not connected.</p>
            <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
              <ExternalLink className="h-4 w-4" />
              Connect in Settings
            </Link>
          </div>
        </SectionCard>
      </div>
    );
  }

  const accessToken = await getValidGoogleAccessToken(userId);
  const calendars = await listCalendars(accessToken);

  // Use selected calendar or fall back to primary
  const selectedCalId = params.cal ?? calendars.find((c) => c.primary)?.id ?? calendars[0]?.id;

  let events: Awaited<ReturnType<typeof listEvents>> = [];
  if (selectedCalId) {
    events = await listEvents(accessToken, selectedCalId, new Date(), addDays(new Date(), 30));
  }

  // Compute stats
  const birthdayCount = events.filter((e) => getCalendarEventKind(e.summary) === "birthday").length;
  const travelCount = events.filter((e) => getCalendarEventKind(e.summary) === "travel").length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <Calendar className="h-6 w-6 text-primary" />
            Calendar
          </h1>
          <p className="mt-1 text-base-content/60">Manage camp events on Google Calendar</p>
        </div>
      </div>

      {/* Stats Summary */}
      {events.length > 0 && (
        <div className="stats stats-vertical lg:stats-horizontal w-full shadow">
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
          <form className="space-y-2">
            <select
              id="cal-select"
              name="cal"
              className="select select-bordered w-full bg-base-200"
              defaultValue={selectedCalId}
            >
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
            <SectionCard title="Create Event">
              <CreateEventForm calendarId={selectedCalId} />
            </SectionCard>
            <SectionCard title="Sync">
              <SyncPanel calendarId={selectedCalId} />
            </SectionCard>
          </div>

          {/* Event List */}
          <SectionCard title="Upcoming Events (30 days)">
            <CalendarEventList calendarId={selectedCalId} initialEvents={events} />
          </SectionCard>
        </>
      )}
    </div>
  );
}
