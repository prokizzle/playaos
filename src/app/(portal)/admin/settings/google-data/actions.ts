"use server";

import { addDays } from "date-fns";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { cancelCalendarEvent, listCalendars, listEvents } from "@/lib/google/calendar";
import { GOOGLE_CALENDAR_SCOPES, GOOGLE_CONTACTS_SCOPES, GOOGLE_DRIVE_SCOPES } from "@/lib/google/constants";
import { getGrantedScopes } from "@/lib/google/scopes";
import { getGoogleTokens, getValidGoogleAccessToken } from "@/lib/google/tokens";
import { createServiceClient } from "@/lib/supabase/server";

export interface ServiceSummary {
  id: string;
  name: string;
  connected: boolean;
  scopes: string[];
  description: string;
}

export interface GoogleDataSummary {
  services: ServiceSummary[];
  tokenExpiresAt: string | null;
}

export async function getGoogleDataSummary() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      const grantedScopes = await getGrantedScopes(supabase, user.id);
      const tokens = await getGoogleTokens(supabase, user.id);

      const calendarConnected = GOOGLE_CALENDAR_SCOPES.every((s) => grantedScopes.includes(s));
      const driveConnected = GOOGLE_DRIVE_SCOPES.some((s) => grantedScopes.includes(s));
      const contactsConnected = GOOGLE_CONTACTS_SCOPES.every((s) => grantedScopes.includes(s));

      const services: ServiceSummary[] = [
        {
          id: "calendar",
          name: "Google Calendar",
          connected: calendarConnected,
          scopes: GOOGLE_CALENDAR_SCOPES.filter((s) => grantedScopes.includes(s)),
          description: calendarConnected
            ? "Read/write access — creates camp events, syncs member birthdays and travel dates"
            : "Not connected",
        },
        {
          id: "drive",
          name: "Google Drive",
          connected: driveConnected,
          scopes: GOOGLE_DRIVE_SCOPES.filter((s) => grantedScopes.includes(s)),
          description: driveConnected
            ? "Read-only access — browse shared camp documents, no data is written"
            : "Not connected",
        },
        {
          id: "contacts",
          name: "Google Contacts",
          connected: contactsConnected,
          scopes: GOOGLE_CONTACTS_SCOPES.filter((s) => grantedScopes.includes(s)),
          description: contactsConnected
            ? "Read/write access — syncs member names, emails, and phone numbers to a contact group"
            : "Not connected",
        },
      ];

      return {
        services,
        tokenExpiresAt: tokens?.token_expires_at ?? null,
      } satisfies GoogleDataSummary;
    },
    { action: "getGoogleDataSummary" },
  );
}

const SYNCED_EVENT_PREFIXES = ["🎂", "🚗", "👋"];

export async function deleteCalendarSyncedEvents(calendarId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);

      // Fetch events for the next year to find synced ones
      const events = await listEvents(accessToken, calendarId, new Date(), addDays(new Date(), 365));

      const syncedEvents = events.filter((e) => SYNCED_EVENT_PREFIXES.some((p) => e.summary.startsWith(p)));

      let deleted = 0;
      for (const event of syncedEvents) {
        try {
          await cancelCalendarEvent(accessToken, calendarId, event.id);
          deleted++;
        } catch {
          // Continue deleting others
        }
      }

      invalidate.adminCalendar();
      return { deleted, total: syncedEvents.length };
    },
    { action: "deleteCalendarSyncedEvents" },
  );
}

export async function getCalendarIds() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);
      return await listCalendars(accessToken);
    },
    { action: "getCalendarIds" },
  );
}
