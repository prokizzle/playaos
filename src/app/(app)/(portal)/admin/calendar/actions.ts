"use server";

import { addDays } from "date-fns";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { ConflictError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { cancelCalendarEvent, createCampEvent, listCalendars, listEvents } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { getActiveYear } from "@/lib/queries/active-year";

export async function getCalendars() {
  return withErrorHandling(
    async () => {
      const { userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);
      return await listCalendars(accessToken);
    },
    { action: "getCalendars" },
  );
}

export async function getCalendarEvents(calendarId: string, startDate?: string, endDate?: string) {
  return withErrorHandling(
    async () => {
      const { userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);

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
      const { userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);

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
      const { userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);

      await cancelCalendarEvent(accessToken, calendarId, eventId);
      invalidate.adminCalendar();
    },
    { action: "deleteEvent" },
  );
}

export async function syncBirthdays(calendarId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);

      // V3: derive year from camp's active year, not server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new ConflictError("No active camp year — set one in Bookkeeping first");
      const year = activeYear.year;

      const attendingYears = await db.query.memberCampYears.findMany({
        columns: { userId: true },
        where: and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
      });

      if (attendingYears.length === 0) return { created: 0 };

      const attendingUserIds = attendingYears.map((cy) => cy.userId);

      const members = await db.query.profiles.findMany({
        columns: { firstName: true, lastName: true, name: true, birthday: true },
        // V1: scope to orgId for cross-tenant profile safety.
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.birthday)),
      });

      if (members.length === 0) return { created: 0 };

      let created = 0;

      for (const member of members) {
        const displayName = member.name ?? `${member.firstName ?? ""} ${member.lastName ?? ""}`.trim();
        const birthday = new Date(member.birthday as string);
        const eventDate = new Date(year, birthday.getMonth(), birthday.getDate());

        await createCampEvent(accessToken, calendarId, {
          summary: `🎂 ${displayName}'s Birthday`,
          start: eventDate,
          end: addDays(eventDate, 1),
          allDay: true,
        });
        created++;
      }

      invalidate.adminCalendar();
      return { created };
    },
    { action: "syncBirthdays" },
  );
}

export async function syncTravelDates(calendarId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);

      // V3: derive year from camp's active year, not server clock.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new ConflictError("No active camp year — set one in Bookkeeping first");
      const year = activeYear.year;

      // Include rows where EITHER arrival OR departure is set so we don't
      // silently drop departure-only members.
      const campYears = await db.query.memberCampYears.findMany({
        columns: { userId: true, arrivalDate: true, departureDate: true },
        where: and(
          eq(memberCampYears.year, year),
          eq(memberCampYears.orgId, orgId),
          or(isNotNull(memberCampYears.arrivalDate), isNotNull(memberCampYears.departureDate)),
        ),
      });

      if (campYears.length === 0) return { created: 0 };

      const userIds = campYears.map((cy) => cy.userId);
      const profileRows = await db.query.profiles.findMany({
        columns: { id: true, firstName: true, lastName: true, name: true },
        // V1: scope to orgId for cross-tenant profile safety.
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, userIds)),
      });

      const profileMap = new Map(profileRows.map((p) => [p.id, p]));

      let created = 0;

      for (const cy of campYears) {
        const profile = profileMap.get(cy.userId);
        if (!profile) continue;
        const displayName = profile.name ?? `${profile.firstName ?? ""} ${profile.lastName ?? ""}`.trim();

        if (cy.arrivalDate) {
          await createCampEvent(accessToken, calendarId, {
            summary: `🚗 ${displayName} arrives`,
            start: new Date(cy.arrivalDate),
            end: addDays(new Date(cy.arrivalDate), 1),
            allDay: true,
          });
          created++;
        }

        if (cy.departureDate) {
          await createCampEvent(accessToken, calendarId, {
            summary: `👋 ${displayName} departs`,
            start: new Date(cy.departureDate),
            end: addDays(new Date(cy.departureDate), 1),
            allDay: true,
          });
          created++;
        }
      }

      invalidate.adminCalendar();
      return { created };
    },
    { action: "syncTravelDates" },
  );
}
