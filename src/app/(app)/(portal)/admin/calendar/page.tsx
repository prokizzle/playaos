import Link from "next/link";

import { addDays } from "date-fns";
import { Calendar, ExternalLink, Settings } from "lucide-react";
import type { Metadata } from "next";

import { getCampCalendarConfig } from "@/app/(app)/(portal)/admin/settings/integrations/camp-calendar-actions";
import { SectionCard } from "@/components/ui/section-card";
import { requireAdminContext } from "@/lib/auth/clerk";
import { listEvents } from "@/lib/google/calendar";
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

export default async function AdminCalendarPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { userId } = await requireAdminContext();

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

  // Check if a camp calendar is configured
  const campCalendar = await getCampCalendarConfig();

  if (!campCalendar) {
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
            <p className="font-medium text-base-content/70">No camp calendar configured</p>
            <p className="mt-1 text-base-content/50 text-sm">
              A super admin needs to configure the camp calendar in Settings before events can be managed.
            </p>
            <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
              <Settings className="h-4 w-4" />
              Configure in Settings
            </Link>
          </div>
        </SectionCard>
      </div>
    );
  }

  const calendarId = campCalendar.id;
  const accessToken = await getValidGoogleAccessToken(userId);

  let events: Awaited<ReturnType<typeof listEvents>> = [];
  try {
    events = await listEvents(accessToken, calendarId, new Date(), addDays(new Date(), 30));
  } catch {
    // Calendar may have been deleted or access revoked — show empty state
  }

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
          <p className="mt-1 text-base-content/60">{campCalendar.name}</p>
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

      {/* Create + Sync */}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Create Event">
          <CreateEventForm calendarId={calendarId} />
        </SectionCard>
        <SectionCard title="Sync">
          <SyncPanel calendarId={calendarId} />
        </SectionCard>
      </div>

      {/* Event List */}
      <SectionCard title="Upcoming Events (30 days)">
        <CalendarEventList calendarId={calendarId} initialEvents={events} />
      </SectionCard>
    </div>
  );
}
