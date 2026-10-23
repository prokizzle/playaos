"use server";

import { addDays } from "date-fns";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { cancelCalendarEvent, createCampEvent, listCalendars, listEvents } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * Parse a date-only column value ("YYYY-MM-DD") as a local date.
 *
 * `new Date("2026-08-20")` is parsed as UTC midnight, so local accessors read the
 * previous day anywhere west of Greenwich. syncBirthdays rebuilds the event date
 * with getMonth()/getDate(), which shifts every birthday one day early in the Americas.
 */
function parseDateOnly(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return new Date(value);
  return new Date(year, month - 1, day);
}

export async function getCalendars() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Calendar");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);
      return await listCalendars(accessToken);
    },
    { action: "getCalendars" },
  );
}

export async function getCalendarEvents(calendarId: string, startDate?: string, endDate?: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Calendar");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);

      const timeMin = startDate ? new Date(startDate) : new Date();
      const timeMax = endDate ? new Date(endDate) : addDays(new Date(), 30);

      return await listEvents(accessToken, calendarId, timeMin, timeMax);
    },
    { action: "getCalendarEvents" },
  );
}

export async function createEvent(
  calendarId: string,
  event: {
    summary: string;
    description?: string;
    location?: string;
    startDate: string;
    endDate: string;
    allDay?: boolean;
  },
) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Calendar");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);

      const result = await createCampEvent(accessToken, calendarId, {
        summary: event.summary,
        description: event.description,
        location: event.location,
        start: new Date(event.startDate),
        end: new Date(event.endDate),
        allDay: event.allDay,
      });

      invalidate.adminCalendar();
      return result;
    },
    { action: "createEvent" },
  );
}

export async function deleteEvent(calendarId: string, eventId: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Calendar");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);

      await cancelCalendarEvent(accessToken, calendarId, eventId);
      invalidate.adminCalendar();
    },
    { action: "deleteEvent" },
  );
}

export async function syncBirthdays(calendarId: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Calendar");
      const user = await requireAuth();
      const serviceClient = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);

      const supabase = await createClient();
      const currentYear = new Date().getFullYear();
      const { data: members } = await supabase
        .from("profiles")
        .select("first_name, last_name, name, birthday, member_camp_years!inner(year)")
        .eq("member_camp_years.year", currentYear)
        .not("birthday", "is", null);

      if (!members || members.length === 0) return { created: 0 };

      let created = 0;
      let failed = 0;
      const year = new Date().getFullYear();

      for (const member of members) {
        const displayName = member.name ?? `${member.first_name ?? ""} ${member.last_name ?? ""}`.trim();
        const birthday = parseDateOnly(member.birthday as string);
        const eventDate = new Date(year, birthday.getMonth(), birthday.getDate());

        try {
          await createCampEvent(accessToken, calendarId, {
            summary: `🎂 ${displayName}'s Birthday`,
            start: eventDate,
            end: addDays(eventDate, 1),
            allDay: true,
          });
          created++;
        } catch (err) {
          failed++;
          logError(err, { action: "syncBirthdays.createEvent", extra: { calendarId, displayName } });
        }
      }

      invalidate.adminCalendar();
      return { created, failed };
    },
    { action: "syncBirthdays" },
  );
}

export async function syncTravelDates(calendarId: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Google Calendar");
      const user = await requireAuth();
      const serviceClient = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);

      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      // Get attending members with travel dates from member_camp_years
      const { data: campYears } = await supabase
        .from("member_camp_years")
        .select("user_id, arrival_date, departure_date")
        .eq("year", currentYear)
        .not("arrival_date", "is", null);

      if (!campYears || campYears.length === 0) return { created: 0 };

      const userIds = campYears.map((cy) => cy.user_id);
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, name")
        .in("id", userIds);

      const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));

      let created = 0;
      let failed = 0;

      for (const cy of campYears) {
        const profile = profileMap.get(cy.user_id);
        if (!profile) continue;
        const displayName = profile.name ?? `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim();

        if (cy.arrival_date) {
          try {
            const arrival = parseDateOnly(cy.arrival_date);
            await createCampEvent(accessToken, calendarId, {
              summary: `🚗 ${displayName} arrives`,
              start: arrival,
              end: addDays(arrival, 1),
              allDay: true,
            });
            created++;
          } catch (err) {
            failed++;
            logError(err, { action: "syncTravelDates.createArrival", extra: { calendarId, userId: cy.user_id } });
          }
        }

        if (cy.departure_date) {
          try {
            const departure = parseDateOnly(cy.departure_date);
            await createCampEvent(accessToken, calendarId, {
              summary: `👋 ${displayName} departs`,
              start: departure,
              end: addDays(departure, 1),
              allDay: true,
            });
            created++;
          } catch (err) {
            failed++;
            logError(err, { action: "syncTravelDates.createDeparture", extra: { calendarId, userId: cy.user_id } });
          }
        }
      }

      invalidate.adminCalendar();
      return { created, failed };
    },
    { action: "syncTravelDates" },
  );
}
