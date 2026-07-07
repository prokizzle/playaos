import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";

// Import schema tables from packages/db via relative path
import { memberCampYears, profiles } from "../../../../../packages/db/src/schema/schema";
import { adminProcedure, router } from "../trpc";

export const calendarRouter = router({
  // ---------------------------------------------------------------------------
  // Google Calendar actions
  // Note: These procedures require Google Calendar API access. The actual
  // Google API calls are left as TODOs pending external service integration.
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — getCalendars */
  getCalendars: adminProcedure.query(async () => {
    // TODO: Requires Google Calendar API — listCalendars(accessToken).
    // Will need Google OAuth token management in the standalone API service.
    return [];
  }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — getCalendarEvents */
  getCalendarEvents: adminProcedure
    .input(
      z.object({
        calendarId: z.string(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
      }),
    )
    .query(async () => {
      // TODO: Requires Google Calendar API — listEvents(accessToken, calendarId, timeMin, timeMax).
      return [];
    }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — createEvent */
  createCalendarEvent: adminProcedure
    .input(
      z.object({
        calendarId: z.string(),
        event: z.object({
          summary: z.string(),
          description: z.string().optional(),
          location: z.string().optional(),
          startDate: z.string(),
          endDate: z.string(),
          allDay: z.boolean().optional(),
        }),
      }),
    )
    .mutation(async () => {
      // TODO: Requires Google Calendar API — createCampEvent(accessToken, calendarId, event).
      return null;
    }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — deleteEvent */
  deleteCalendarEvent: adminProcedure
    .input(z.object({ calendarId: z.string(), eventId: z.string() }))
    .mutation(async () => {
      // TODO: Requires Google Calendar API — cancelCalendarEvent(accessToken, calendarId, eventId).
    }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — syncBirthdays */
  syncBirthdays: adminProcedure.input(z.object({ calendarId: z.string() })).mutation(async ({ ctx }) => {
    // Step 1: Fetch attending members for current year (DB query — works without Google API)
    const currentYear = new Date().getFullYear();

    const attendingYears = await ctx.dbAdmin
      .select({ userId: memberCampYears.userId })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, ctx.orgId)));

    if (attendingYears.length === 0) return { created: 0 };

    const attendingUserIds = attendingYears.map((cy) => cy.userId);

    const members = await ctx.dbAdmin
      .select({
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        name: profiles.name,
        birthday: profiles.birthday,
      })
      .from(profiles)
      .where(and(eq(profiles.orgId, ctx.orgId), inArray(profiles.id, attendingUserIds), isNotNull(profiles.birthday)));

    if (members.length === 0) return { created: 0 };

    // Step 2: Create calendar events via Google API
    // TODO: Requires Google Calendar API — createCampEvent for each member birthday.
    // Will need: getValidGoogleAccessToken, createCampEvent.
    // For now, return the count of members that would have events created.
    return { created: 0, pendingMembers: members.length };
  }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — syncTravelDates */
  syncTravelDates: adminProcedure.input(z.object({ calendarId: z.string() })).mutation(async ({ ctx }) => {
    // Step 1: Fetch attending members with travel dates (DB query — works without Google API)
    const currentYear = new Date().getFullYear();

    const campYearsData = await ctx.dbAdmin
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, ctx.orgId),
          isNotNull(memberCampYears.arrivalDate),
        ),
      );

    if (campYearsData.length === 0) return { created: 0 };

    const userIds = campYearsData.map((cy) => cy.userId);
    const profileRows = await ctx.dbAdmin
      .select({ id: profiles.id, firstName: profiles.firstName, lastName: profiles.lastName, name: profiles.name })
      .from(profiles)
      .where(and(eq(profiles.orgId, ctx.orgId), inArray(profiles.id, userIds)));

    // Step 2: Create calendar events via Google API
    // TODO: Requires Google Calendar API — createCampEvent for each travel date.
    // Will need: getValidGoogleAccessToken, createCampEvent.
    // Count potential events (arrival + departure per member).
    let potentialEvents = 0;
    const profileMap = new Map(profileRows.map((p) => [p.id, p]));
    for (const cy of campYearsData) {
      if (!profileMap.get(cy.userId)) continue;
      if (cy.arrivalDate) potentialEvents++;
      if (cy.departureDate) potentialEvents++;
    }

    return { created: 0, pendingEvents: potentialEvents };
  }),
});
