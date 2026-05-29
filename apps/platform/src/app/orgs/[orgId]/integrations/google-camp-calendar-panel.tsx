"use client";

import { useState } from "react";

import type { GoogleCalendar } from "@playa-os/portal-data/google/calendar";
import { Badge, Button, Card } from "@playaos/ui-kit";

export interface GoogleCampCalendarActions {
  pickOrgCampCalendar: (orgId: string, calendarId: string, calendarName: string) => Promise<{ success: boolean }>;
  disconnectOrgGoogle: (orgId: string) => Promise<{ success: boolean }>;
  listOrgWritableCalendars: (
    orgId: string,
  ) => Promise<{ success: true; calendars: GoogleCalendar[] } | { success: false; error: string }>;
}

interface GoogleCampCalendarPanelProps {
  orgId: string;
  connected: boolean;
  calendarName: string | null;
  actions: GoogleCampCalendarActions;
}

export function GoogleCampCalendarPanel({ orgId, connected, calendarName, actions }: GoogleCampCalendarPanelProps) {
  const [calendars, setCalendars] = useState<GoogleCalendar[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleChoose() {
    setBusy(true);
    try {
      const result = await actions.listOrgWritableCalendars(orgId);
      setCalendars(result.success ? result.calendars : []);
    } catch {
      setCalendars([]);
    } finally {
      setBusy(false);
    }
  }

  async function handlePick(cal: GoogleCalendar) {
    setBusy(true);
    try {
      await actions.pickOrgCampCalendar(orgId, cal.id, cal.summary);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      await actions.disconnectOrgGoogle(orgId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Google camp calendar"
      subtitle="Org-level Google connection for the shared camp calendar. Survives any admin disconnecting."
      className="shadow-sm"
      actions={
        <Badge tone={connected ? "success" : "ghost"} size="sm">
          {connected ? "Connected" : "Not connected"}
        </Badge>
      }
    >
      {!connected ? (
        <Button asChild variant="primary" size="sm">
          <a href={`/orgs/${orgId}/integrations/google/connect`}>Connect Google</a>
        </Button>
      ) : (
        <div className="space-y-3">
          <p className="text-base-content/70 text-sm">
            {calendarName ? `Camp calendar: ${calendarName}` : "No camp calendar chosen yet."}
          </p>
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={handleChoose}>
              Choose calendar
            </Button>
            <Button variant="error" className="btn-outline" size="sm" loading={busy} onClick={handleDisconnect}>
              Disconnect
            </Button>
          </div>
          {calendars ? (
            <ul className="space-y-1">
              {calendars.map((cal) => (
                <li key={cal.id}>
                  <Button variant="ghost" size="sm" onClick={() => handlePick(cal)}>
                    {cal.summary}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </Card>
  );
}
