import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";

// Import schema tables from packages/db via relative path
import {
  campGamesEvents,
  campGamesMedals,
  campGamesRoles,
  campGamesTeamMembers,
  campGamesTeams,
  memberCampYears,
  profiles,
} from "../../../../../packages/db/src/schema/schema.js";
import { adminProcedure, router } from "../trpc";

export const calendarRouter = router({
  // ---------------------------------------------------------------------------
  // Google Calendar actions
  // Note: These procedures require Google Calendar API access. The actual
  // Google API calls are left as TODOs pending external service integration.
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — getCalendars */
  getCalendars: adminProcedure.query(async ({ ctx }) => {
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
    .query(async ({ input, ctx }) => {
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
    .mutation(async ({ input, ctx }) => {
      // TODO: Requires Google Calendar API — createCampEvent(accessToken, calendarId, event).
      return null;
    }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — deleteEvent */
  deleteCalendarEvent: adminProcedure
    .input(z.object({ calendarId: z.string(), eventId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // TODO: Requires Google Calendar API — cancelCalendarEvent(accessToken, calendarId, eventId).
    }),

  /** Port from src/app/(app)/(portal)/admin/calendar/actions.ts — syncBirthdays */
  syncBirthdays: adminProcedure.input(z.object({ calendarId: z.string() })).mutation(async ({ input, ctx }) => {
    // Step 1: Fetch attending members for current year (DB query — works without Google API)
    const currentYear = new Date().getFullYear();

    const attendingYears = await ctx.db
      .select({ userId: memberCampYears.userId })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, ctx.orgId)));

    if (attendingYears.length === 0) return { created: 0 };

    const attendingUserIds = attendingYears.map((cy) => cy.userId);

    const members = await ctx.db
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
  syncTravelDates: adminProcedure.input(z.object({ calendarId: z.string() })).mutation(async ({ input, ctx }) => {
    // Step 1: Fetch attending members with travel dates (DB query — works without Google API)
    const currentYear = new Date().getFullYear();

    const campYearsData = await ctx.db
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
    const profileRows = await ctx.db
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

  // ---------------------------------------------------------------------------
  // Camp Games / Events actions
  // Source: src/app/(app)/(portal)/admin/camp-events/actions.ts
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — createTeam */
  createTeam: adminProcedure
    .input(
      z.object({
        name: z.string(),
        color: z.string().optional(),
        mascot: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(campGamesTeams).values({
        year: new Date().getFullYear(),
        name: input.name,
        color: input.color || null,
        mascot: input.mascot || null,
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — deleteTeam */
  deleteTeam: adminProcedure.input(z.object({ teamId: z.string() })).mutation(async ({ input, ctx }) => {
    // Soft delete: set isActive to false
    await ctx.db
      .update(campGamesTeams)
      .set({ isActive: false })
      .where(and(eq(campGamesTeams.id, input.teamId), eq(campGamesTeams.orgId, ctx.orgId)));
  }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — addTeamMember */
  addTeamMember: adminProcedure
    .input(
      z.object({
        teamId: z.string(),
        userId: z.string(),
        role: z.string().default("participant"),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(campGamesTeamMembers).values({
        teamId: input.teamId,
        userId: input.userId,
        role: input.role,
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — removeTeamMember */
  removeTeamMember: adminProcedure.input(z.object({ memberId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db
      .delete(campGamesTeamMembers)
      .where(and(eq(campGamesTeamMembers.id, input.memberId), eq(campGamesTeamMembers.orgId, ctx.orgId)));
  }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — createEvent (camp games) */
  createCampGamesEvent: adminProcedure
    .input(
      z.object({
        name: z.string(),
        description: z.string().optional(),
        scoring_type: z.string().optional(),
        max_score: z.number().optional(),
        scheduled_time: z.string().optional(),
        location: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(campGamesEvents).values({
        year: new Date().getFullYear(),
        name: input.name,
        description: input.description || null,
        scoringType: input.scoring_type || "points",
        maxScore: input.max_score ?? null,
        scheduledTime: input.scheduled_time || null,
        location: input.location || null,
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — deleteEvent (camp games) */
  deleteCampGamesEvent: adminProcedure.input(z.object({ eventId: z.string() })).mutation(async ({ input, ctx }) => {
    // Soft delete: set isActive to false
    await ctx.db
      .update(campGamesEvents)
      .set({ isActive: false })
      .where(and(eq(campGamesEvents.id, input.eventId), eq(campGamesEvents.orgId, ctx.orgId)));
  }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — updateMedals */
  updateMedals: adminProcedure
    .input(
      z.object({
        medalType: z.string(),
        quantityOrdered: z.number(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .insert(campGamesMedals)
        .values({
          year: new Date().getFullYear(),
          medalType: input.medalType,
          quantityOrdered: input.quantityOrdered,
          notes: input.notes || null,
          updatedAt: new Date().toISOString(),
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [campGamesMedals.year, campGamesMedals.medalType],
          set: {
            quantityOrdered: input.quantityOrdered,
            notes: input.notes || null,
            updatedAt: new Date().toISOString(),
          },
        });
    }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — assignRole */
  assignRole: adminProcedure
    .input(
      z.object({
        eventId: z.string().optional(),
        roleType: z.string(),
        userId: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(campGamesRoles).values({
        eventId: input.eventId || null,
        roleType: input.roleType,
        userId: input.userId || null,
        notes: input.notes || null,
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/camp-events/actions.ts — removeRole */
  removeRole: adminProcedure.input(z.object({ roleId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db
      .delete(campGamesRoles)
      .where(and(eq(campGamesRoles.id, input.roleId), eq(campGamesRoles.orgId, ctx.orgId)));
  }),
});
