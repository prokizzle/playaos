"use server";

import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { cancelCalendarEvent, createCampEvent, listCalendars, listEvents } from "@playa-os/portal-data/google/calendar";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { addDays } from "date-fns";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";

import { activeParticipationCondition } from "@/lib/active-event-participants";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

interface TravelRow {
  userId: string;
  arrivalDate: string | null;
  departureDate: string | null;
}

/**
 * Who a calendar sync covers (ADR-132): an event's active participants, or the annual year's
 * attendees. Rows carry their travel dates; `withTravelOnly` keeps rows with either date set.
 */
async function loadSyncRows(orgId: string, scope: RenderableEventScope, withTravelOnly: boolean): Promise<TravelRow[]> {
  if (scope.kind === "event") {
    return dbAdmin
      .select({
        userId: eventParticipations.profileId,
        arrivalDate: eventParticipations.arrivalDate,
        departureDate: eventParticipations.departureDate,
      })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, scope.event.id),
          activeParticipationCondition(),
          ...(withTravelOnly
            ? [or(isNotNull(eventParticipations.arrivalDate), isNotNull(eventParticipations.departureDate))]
            : []),
        ),
      );
  }
  return dbAdmin.query.memberCampYears.findMany({
    columns: { userId: true, arrivalDate: true, departureDate: true },
    where: and(
      eq(memberCampYears.year, scope.year),
      eq(memberCampYears.orgId, orgId),
      ...(withTravelOnly ? [or(isNotNull(memberCampYears.arrivalDate), isNotNull(memberCampYears.departureDate))] : []),
    ),
  });
}

/**
 * Parse a date-only column value ("YYYY-MM-DD") as a local date.
 *
 * `new Date("2026-08-20")` is parsed as UTC midnight, so every local accessor on it —
 * getDate(), getMonth() — reads the *previous* day anywhere west of Greenwich. That
 * matters because createCampEvent formats all-day events with local Y/M/D (deliberately;
 * Google wants the calendar's local date, not the UTC one). Mixing a UTC-parsed value
 * with a local-read formatter puts every birthday and travel event one day early.
 *
 * Production runs UTC so this is latent there, but it is wrong for any runtime west of
 * UTC — including a developer machine anywhere in the Americas.
 */
function parseDateOnly(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return new Date(value);
  return new Date(year, month - 1, day);
}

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

/**
 * Push birthdays for the scope the page rendered (`scopeToken`, re-authorized here): an event's
 * active participants, or the annual year's attendees. Birthdays land in that scope's year.
 */
export async function syncBirthdays(calendarId: string, scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, profileId, role } = await requireAdminContext();
      // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
      // Read access: this reads portal rows and writes only to Google Calendar, so it still runs for
      // an archived event (ADR-132; allowlisted in event-scope-delegated-actor.test.ts).
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
        { access: "read" },
      );
      const accessToken = await getValidGoogleAccessToken(userId);
      const year = scope.year;

      const attendingYears = await loadSyncRows(orgId, scope, false);

      if (attendingYears.length === 0) return { created: 0 };

      const attendingUserIds = attendingYears.map((cy) => cy.userId);

      const members = await dbAdmin.query.profiles.findMany({
        columns: { firstName: true, lastName: true, name: true, birthday: true },
        // V1: scope to orgId so attendingUserIds (from this org) can't leak
        // cross-tenant profiles if a userId collided across orgs.
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.birthday)),
      });

      if (members.length === 0) return { created: 0 };

      let created = 0;

      for (const member of members) {
        const displayName = member.name ?? `${member.firstName ?? ""} ${member.lastName ?? ""}`.trim();
        const birthday = parseDateOnly(member.birthday as string);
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

/**
 * Push arrivals and departures for the scope the page rendered (`scopeToken`, re-authorized here):
 * an event's active participants with that event's travel dates, or the annual year's attendees.
 */
export async function syncTravelDates(calendarId: string, scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, profileId, role } = await requireAdminContext();
      // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
      // Read access: this reads portal rows and writes only to Google Calendar, so it still runs for
      // an archived event (ADR-132; allowlisted in event-scope-delegated-actor.test.ts).
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
        { access: "read" },
      );
      const accessToken = await getValidGoogleAccessToken(userId);

      // Include rows where EITHER arrival OR departure is set so we don't
      // silently drop departure-only members.
      const campYears = await loadSyncRows(orgId, scope, true);

      if (campYears.length === 0) return { created: 0 };

      const userIds = campYears.map((cy) => cy.userId);
      const profileRows = await dbAdmin.query.profiles.findMany({
        columns: { id: true, firstName: true, lastName: true, name: true },
        // V1: scope to orgId for the cross-org safety same as syncBirthdays.
        where: and(eq(profiles.orgId, orgId), inArray(profiles.id, userIds)),
      });

      const profileMap = new Map(profileRows.map((p) => [p.id, p]));

      let created = 0;

      for (const cy of campYears) {
        const profile = profileMap.get(cy.userId);
        if (!profile) continue;
        const displayName = profile.name ?? `${profile.firstName ?? ""} ${profile.lastName ?? ""}`.trim();

        if (cy.arrivalDate) {
          const arrival = parseDateOnly(cy.arrivalDate);
          await createCampEvent(accessToken, calendarId, {
            summary: `🚗 ${displayName} arrives`,
            start: arrival,
            end: addDays(arrival, 1),
            allDay: true,
          });
          created++;
        }

        if (cy.departureDate) {
          const departure = parseDateOnly(cy.departureDate);
          await createCampEvent(accessToken, calendarId, {
            summary: `👋 ${displayName} departs`,
            start: departure,
            end: addDays(departure, 1),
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
