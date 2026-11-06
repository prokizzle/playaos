import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getBuildStrikeReport,
  getDashboardMetrics,
  getEventBuildStrikeReport,
  getEventDashboardMetrics,
} from "@playa-os/db";

import {
  eventIdField,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveRequiredYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const DashboardMetricsSchema = z
  .object({
    year: z.number().int(),
    eventId: eventIdField,
    asOf: z.string(),
    totalHeadcount: z.number().int(),
    memberCount: z.number().int(),
    adminCount: z.number().int(),
    pendingApplications: z.number().int(),
    totalCollected: z.number(),
    unpaidMembers: z.number().int(),
    upcomingShifts: z.number().int(),
    availableShelters: z.number().int(),
    openInvites: z.number().int(),
    confirmedBuildWeek: z.number().int(),
    strikeCrewCount: z.number().int(),
    nextUpCount: z.number().int(),
    nextUpTitle: z.string().nullable(),
  })
  .openapi("DashboardMetrics");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ReportsError");

const scopedErrors = {
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid or missing scope" },
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  404: {
    content: { "application/json": { schema: ErrorSchema } },
    description: "Event not found in this organization",
  },
  409: eventRequired409,
  429: rateLimit429(ErrorSchema),
};

const SCOPE_NOTE =
  "Requires `eventId` or `year` (ADR-132): neither is 400. An event outside the organization is 404, a year that disagrees with `eventId` is 400, and a year matching several events fails with 409 EVENT_REQUIRED. A year with no event reads the annual data.";

const BuildStrikeRowSchema = z
  .object({
    userId: z.string(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    isBuildWeek: z.boolean().nullable(),
    isStrike: z.boolean().nullable(),
    buildArrivalDate: z.string().nullable(),
    departureDate: z.string().nullable(),
    appBuildArrival: z.string().nullable(),
    appBuildSkills: z.string().nullable(),
    appStrikeDeparture: z.string().nullable(),
    appStrikeHelp: z.string().nullable(),
  })
  .openapi("BuildStrikeReportRow");

const dashboardRoute = createRoute({
  method: "get",
  path: "/reports/dashboard",
  tags: ["Reports"],
  summary: "Get admin dashboard metrics",
  description: `Headcount, dues, shifts, shelter, and upcoming-dates rollup — the same numbers as the admin dashboard hub. An event reads its own applications, dues, shifts, shelters, crew and dates; member, admin and open-invite counts are organization-wide either way. ${SCOPE_NOTE} Requires the reports:read scope. \`asOf\` is a YYYY-MM-DD cutoff the caller supplies (camp-local date); the helper does not use the server clock.`,
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
      asOf: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .openapi({ description: "YYYY-MM-DD cutoff for upcoming shifts and dates" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: DashboardMetricsSchema } }, description: "Dashboard metrics" },
    ...scopedErrors,
  },
});

const buildStrikeRoute = createRoute({
  method: "get",
  path: "/reports/build-strike",
  tags: ["Reports"],
  summary: "Build/strike availability report",
  description: `Members who flagged build-week or strike, with their profile and the matching application's build/strike answers. An event reads its participations' crew flags and its own applications; a year reads that camp year. ${SCOPE_NOTE} Requires the reports:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: {
        "application/json": { schema: z.object({ eventId: eventIdField, data: z.array(BuildStrikeRowSchema) }) },
      },
      description: "Build/strike rows",
    },
    ...scopedErrors,
  },
});

export const reportsRouter = new OpenAPIHono();

// Org-level (ADR-086): reports are an admin surface — the key acts as the camp, no member token.
reportsRouter.use("*", ...withApiKey());

reportsRouter.openapi(
  dashboardRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "reports:read");
    const { asOf, ...scopeParams } = c.req.valid("query");
    const scope = await resolveRequiredYearedEventScope(orgId, scopeParams);
    if (scope.kind === "event") {
      const metrics = await getEventDashboardMetrics(orgId, scope.event.id, scope.year, asOf);
      return c.json({ ...metrics, eventId: scope.event.id }, 200);
    }
    return c.json({ ...(await getDashboardMetrics(orgId, scope.year, asOf)), eventId: null }, 200);
  },
  rejectInvalidScopeParams,
);

reportsRouter.openapi(
  buildStrikeRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "reports:read");
    const params = c.req.valid("query");
    // The event report is keyed by org and event alone and returns no year, so an undated event
    // reads by `eventId` without one; only a year-only request needs the yeared resolution.
    const scope = params.eventId
      ? await resolveRequestEventScope(orgId, params)
      : await resolveRequiredYearedEventScope(orgId, params);
    if (scope.kind === "event") {
      return c.json({ eventId: scope.event.id, data: await getEventBuildStrikeReport(orgId, scope.event.id) }, 200);
    }
    return c.json({ eventId: null, data: await getBuildStrikeReport(orgId, scope.year) }, 200);
  },
  rejectInvalidScopeParams,
);
