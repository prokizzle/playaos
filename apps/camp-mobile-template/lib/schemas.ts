// Response shapes of the camp-site-template mobile backend (/api/app/v1). The phone validates every
// body: a newer or misconfigured backend shows "unavailable" instead of crashing a screen. Only the
// fields the app renders are kept.
import { z } from 'zod';

export const campSchema = z.object({
  camp: z.object({
    id: z.string().nullable(),
    name: z.string(),
    slug: z.string(),
    tagline: z.string().nullable(),
    description: z.string().nullable(),
    logoUrl: z.string().nullable(),
  }),
  accent: z.string(),
  source: z.enum(['playaos', 'site-config']),
});
export type CampInfo = z.infer<typeof campSchema>;

export const eventSchema = z.object({
  id: z.string(),
  name: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  timezone: z.string().nullable(),
});
export type CampEvent = z.infer<typeof eventSchema>;
export const eventsSchema = z.object({ events: z.array(eventSchema) });

export const memberSchema = z.object({
  member: z.object({
    profileId: z.string(),
    orgId: z.string(),
    name: z.string().nullable(),
    email: z.string(),
    role: z.string(),
  }),
});
export type Member = z.infer<typeof memberSchema>['member'];

export const dashboardSchema = z.object({
  dashboard: z.object({
    eventId: z.string().nullable(),
    pendingDocuments: z.array(z.object({ id: z.string(), name: z.string() })),
    hasShelterAssignment: z.boolean(),
    upcomingShiftCount: z.number(),
    importantDates: z.array(z.object({ id: z.string(), title: z.string(), date: z.string() })),
    upcomingMeetings: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        isMandatory: z.boolean(),
        earliestDate: z.string(),
        hasRsvped: z.boolean(),
      }),
    ),
  }),
});
export type Dashboard = z.infer<typeof dashboardSchema>['dashboard'];

export const errorSchema = z.object({
  error: z.string(),
  reason: z.string().optional(),
  message: z.string().optional(),
  candidates: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
});
