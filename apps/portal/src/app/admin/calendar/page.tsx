import Link from "next/link";

import { db } from "@playa-os/db/client";
import { appConfig } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listEvents } from "@playa-os/portal-data/google/calendar";
import { GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";
import { hasAllScopes } from "@playa-os/portal-data/google/scopes";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { Button, Card } from "@playaos/ui-kit";
import { addDays } from "date-fns";
import { eq } from "drizzle-orm";
import { Calendar, ExternalLink, Settings } from "lucide-react";
import type { Metadata } from "next";

import { CalendarEventList } from "./calendar-event-list";
import { CreateEventForm } from "./create-event-form";
import { getCalendarEventKind } from "./event-kinds";
import { SyncPanel } from "./sync-panel";
export const metadata: Metadata = {
  title: "Calendar | Admin",
  description: "Manage camp events on Google Calendar",
};

// Inline helper — admin/settings/integrations is not yet extracted to apps/portal.
// When that slice extracts, lift this into @playa-os/portal-data/queries/camp-calendar.
async function getCampCalendarConfig(orgId: string) {
  const config = await db.query.appConfig.findFirst({
    where: eq(appConfig.orgId, orgId),
    columns: { campGoogleCalendarId: true, campGoogleCalendarName: true },
  });
  if (!config?.campGoogleCalendarId) return null;
  return { id: config.campGoogleCalendarId, name: config.campGoogleCalendarName ?? "Camp Calendar" };
}

export default async function AdminCalendarPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId, userId } = await requireAdminContext();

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

        <Card>
          <div className="py-8 text-center">
            <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" aria-hidden="true" />
            <p className="text-base-content/60">Google Calendar is not connected.</p>
            <Button asChild variant="primary" size="sm" className="mt-4">
              <Link href="/admin/settings/integrations">
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Connect in Settings
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // V1: scope query to orgId (was already via root helper; explicit here now).
  const campCalendar = await getCampCalendarConfig(orgId);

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

        <Card>
          <div className="py-8 text-center">
            <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" aria-hidden="true" />
            <p className="font-medium text-base-content/70">No camp calendar configured</p>
            <p className="mt-1 text-base-content/50 text-sm">
              A super admin needs to configure the camp calendar in Settings before events can be managed.
            </p>
            <Button asChild variant="primary" size="sm" className="mt-4">
              <Link href="/admin/settings/integrations">
                <Settings className="h-4 w-4" aria-hidden="true" />
                Configure in Settings
              </Link>
            </Button>
          </div>
        </Card>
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
            <Calendar className="h-6 w-6 text-primary" aria-hidden="true" />
            Calendar
          </h1>
          <p className="mt-1 text-base-content/60">{campCalendar.name}</p>
        </div>
      </div>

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

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Create Event">
          <CreateEventForm calendarId={calendarId} />
        </Card>
        <Card title="Sync">
          <SyncPanel calendarId={calendarId} />
        </Card>
      </div>

      <Card title="Upcoming Events (30 days)">
        <CalendarEventList calendarId={calendarId} initialEvents={events} />
      </Card>
    </div>
  );
}
