import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listEvents } from "@playa-os/portal-data/google/calendar";
import { resolveCampCalendarAccess } from "@playa-os/portal-data/google/camp-calendar";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, Card } from "@playaos/ui-kit";
import { addDays } from "date-fns";
import { Calendar, Settings } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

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
  const { orgId, userId, profileId, role } = await requireAdminContext();

  // Gate the camp-calendar UI on whether camp-calendar ACCESS resolves — not on the
  // viewing admin's personal Google scopes. With dual-auth (ADR-027) the camp calendar
  // can come from the ORG connection, whose token is valid regardless of whether this
  // admin connected their personal Google. resolveCampCalendarAccess only returns:
  //   - org access when the org token is valid, and
  //   - legacy access when the admin's personal token (+ scopes) is usable.
  // So `access` presence already implies a usable token+scopes for whichever source —
  // no separate personal-scope gate needed.
  // Fetching a valid token can throw GoogleAuthError (token revoked / not connected /
  // missing admin token) — degrade to the "no camp calendar configured" empty state
  // below instead of crashing the page.
  let access: Awaited<ReturnType<typeof resolveCampCalendarAccess>> = null;
  try {
    access = await resolveCampCalendarAccess(orgId, userId);
  } catch (err) {
    logError(err, { action: "admin-calendar-resolve-camp-calendar", extra: { orgId } });
  }

  if (!access) {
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

  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  const campCalendar = access.calendar;
  const calendarId = access.calendar.id;
  const accessToken = access.accessToken;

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
          {/* Sync pushes one scope's people (ADR-132): the selected event's, or the annual year's. */}
          {scope.kind === "event" || scope.kind === "annual" ? (
            <SyncPanel key={eventScopeToken(scope)} calendarId={calendarId} scopeToken={eventScopeToken(scope)} />
          ) : (
            <AdminScopeUnavailable scope={scope} action="/admin/calendar" feature="member sync" />
          )}
        </Card>
      </div>

      <Card title="Upcoming Events (30 days)">
        <CalendarEventList calendarId={calendarId} initialEvents={events} />
      </Card>
    </div>
  );
}
