import Link from "next/link";

import { addDays } from "date-fns";
import { Calendar, Settings } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { listEvents } from "@/lib/google/calendar";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";
import { hasAllScopes } from "@/lib/google/scopes";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { getCampCalendarConfig } from "../settings/integrations/camp-calendar-actions";
import { createEvent, deleteEvent, getCalendarEvents, syncBirthdays, syncTravelDates } from "./actions";
import { CalendarEventList } from "./calendar-event-list";
import { CreateEventForm } from "./create-event-form";
import { SyncPanel } from "./sync-panel";

export const metadata: Metadata = {
  title: "Calendar | Admin",
  description: "Manage camp events on Google Calendar",
};

export default async function AdminCalendarPage() {
  redirectToPlayaosPortal("/admin/calendar");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const serviceClient = createServiceClient();
  const connected = await hasAllScopes(serviceClient, user.id, GOOGLE_CALENDAR_SCOPES);

  if (!connected) {
    return (
      <div className="space-y-6">
        <PageHeader title="Calendar" subtitle="Manage camp events on Google Calendar" />

        <div className="rounded-lg border py-12 text-center">
          <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">Google Calendar is not connected.</p>
          <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
            <Settings className="h-4 w-4" />
            Connect in Settings
          </Link>
        </div>
      </div>
    );
  }

  const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);

  // Read org-wide camp calendar config
  const campCalendar = await getCampCalendarConfig();

  // If no camp calendar is configured, show a prompt
  if (!campCalendar) {
    return (
      <div className="space-y-6">
        <PageHeader title="Calendar" subtitle="Manage camp events on Google Calendar" />
        <div className="rounded-lg border py-12 text-center">
          <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">No camp calendar has been configured yet.</p>
          <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
            <Settings className="h-4 w-4" />
            Configure in Integrations
          </Link>
        </div>
      </div>
    );
  }

  const selectedCalId = campCalendar.id;
  const events = await listEvents(accessToken, selectedCalId, new Date(), addDays(new Date(), 30));

  // Compute stats
  const birthdayCount = events.filter((e) => e.summary.startsWith("🎂")).length;
  const travelCount = events.filter((e) => e.summary.startsWith("🚗") || e.summary.startsWith("👋")).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        subtitle={campCalendar.name}
        actions={
          <Link href="/admin/settings/integrations" className="btn btn-ghost btn-sm gap-2">
            <Settings className="h-4 w-4" />
            Change
          </Link>
        }
      />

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

      {/* Create + Sync */}
      <div className="grid gap-6 lg:grid-cols-2">
        <CreateEventForm calendarId={selectedCalId} actions={{ createEvent }} />
        <SyncPanel calendarId={selectedCalId} actions={{ syncBirthdays, syncTravelDates }} />
      </div>

      {/* Event List */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Calendar className="h-5 w-5 text-primary" />
          Upcoming Events (30 days)
        </h2>
        <CalendarEventList
          calendarId={selectedCalId}
          initialEvents={events}
          actions={{ getCalendarEvents, deleteEvent }}
        />
      </section>
    </div>
  );
}
