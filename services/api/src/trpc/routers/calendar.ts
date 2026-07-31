import { z } from "zod";

import { notImplementedOnFrozenTrpc } from "../not-implemented";
import { adminProcedure, router } from "../trpc";

/**
 * Google Calendar router — frozen tRPC stubs (ADR-054).
 * Every procedure fails loudly; do not return empty placeholders.
 */
export const calendarRouter = router({
  getCalendars: adminProcedure.query(async () => {
    notImplementedOnFrozenTrpc("Google Calendar listCalendars");
  }),

  getCalendarEvents: adminProcedure
    .input(
      z.object({
        calendarId: z.string(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
      }),
    )
    .query(async () => {
      notImplementedOnFrozenTrpc("Google Calendar listEvents");
    }),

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
      notImplementedOnFrozenTrpc("Google Calendar createCampEvent");
    }),

  deleteCalendarEvent: adminProcedure
    .input(z.object({ calendarId: z.string(), eventId: z.string() }))
    .mutation(async () => {
      notImplementedOnFrozenTrpc("Google Calendar cancelCalendarEvent");
    }),

  syncBirthdays: adminProcedure.input(z.object({ calendarId: z.string() })).mutation(async () => {
    notImplementedOnFrozenTrpc("Google Calendar birthday sync");
  }),

  syncTravelDates: adminProcedure.input(z.object({ calendarId: z.string() })).mutation(async () => {
    notImplementedOnFrozenTrpc("Google Calendar travel-date sync");
  }),
});
