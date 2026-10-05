import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getBuildStrikeReport, getDashboardMetrics } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const DashboardMetricsSchema = z
  .object({
    year: z.number().int(),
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
  description:
    "Headcount, dues, shifts, shelter, and upcoming-dates rollup for a camp year — the same numbers as the admin dashboard hub. Requires the reports:read scope. `asOf` is a YYYY-MM-DD cutoff the caller supplies (camp-local date); the helper does not use the server clock.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().openapi({ description: "Camp year" }),
      asOf: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .openapi({ description: "YYYY-MM-DD cutoff for upcoming shifts and dates" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: DashboardMetricsSchema } }, description: "Dashboard metrics" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const buildStrikeRoute = createRoute({
  method: "get",
  path: "/reports/build-strike",
  tags: ["Reports"],
  summary: "Build/strike availability report",
  description:
    "Members who flagged build-week or strike for a camp year, with their profile and the current-year application's build/strike answers. Requires the reports:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({ year: z.coerce.number().int().openapi({ description: "Camp year" }) }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(BuildStrikeRowSchema) }) } },
      description: "Build/strike rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const reportsRouter = new OpenAPIHono();

// Org-level (ADR-086): reports are an admin surface — the key acts as the camp, no member token.
reportsRouter.use("*", ...withApiKey());

reportsRouter.openapi(dashboardRoute, async (c) => {
  const { orgId } = requireApiScope(c, "reports:read");
  const { year, asOf } = c.req.valid("query");
  const metrics = await getDashboardMetrics(orgId, year, asOf);
  return c.json(metrics, 200);
});

reportsRouter.openapi(buildStrikeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "reports:read");
  const { year } = c.req.valid("query");
  return c.json({ data: await getBuildStrikeReport(orgId, year) }, 200);
});
