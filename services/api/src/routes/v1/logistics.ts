import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getLogisticsSummary,
  getRvAmperageTotals,
  getShelterTypeDistribution,
  getTshirtSizeTotals,
  listDailyHeadcount,
  listUnsureDateMembers,
} from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const LogisticsSummarySchema = z
  .object({
    year: z.number().int(),
    buildWeekCount: z.number().int(),
    confirmedBuildWeek: z.number().int(),
    strikeCrewCount: z.number().int(),
    sapAllocated: z.number().int(),
    sapAssigned: z.number().int(),
    sapRemaining: z.number().int(),
    peakAttendance: z.number().int(),
    unsureDateCount: z.number().int(),
    ticketGapCount: z.number().int(),
    vehiclePassGapCount: z.number().int(),
  })
  .openapi("LogisticsSummary");

const DailyHeadcountSchema = z
  .object({
    orgId: z.string().nullable(),
    dateValue: z.string().nullable(),
    totalPresent: z.number().int().nullable(),
    vegans: z.number().int().nullable(),
    vegetarians: z.number().int().nullable(),
    glutenFree: z.number().int().nullable(),
    dairyFree: z.number().int().nullable(),
    nutAllergies: z.number().int().nullable(),
    otherRestrictions: z.number().int().nullable(),
    unknownDates: z.number().int().nullable(),
    projectedPresent: z.number().int().nullable(),
  })
  .openapi("DailyHeadcount");

const UnsureDateMemberSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    arrivalDate: z.string().nullable(),
    departureDate: z.string().nullable(),
  })
  .openapi("UnsureDateMember");

const RvAmperageTotalSchema = z
  .object({
    orgId: z.string().nullable(),
    amperage: z.string().nullable(),
    rvCount: z.number().int().nullable(),
    totalLengthFt: z.number().int().nullable(),
  })
  .openapi("RvAmperageTotal");

const ShelterTypeDistributionSchema = z
  .object({
    orgId: z.string().nullable(),
    shelterType: z.string().nullable(),
    shelterCount: z.number().int().nullable(),
    totalCapacity: z.number().int().nullable(),
    currentOccupants: z.number().int().nullable(),
  })
  .openapi("ShelterTypeDistribution");

const TshirtSizeTotalSchema = z
  .object({
    orgId: z.string().nullable(),
    size: z.string().nullable(),
    count: z.number().int().nullable(),
  })
  .openapi("TshirtSizeTotal");

const LogisticsBreakdownsSchema = z
  .object({
    rvAmperage: z.array(RvAmperageTotalSchema),
    shelterTypes: z.array(ShelterTypeDistributionSchema),
    tshirtSizes: z.array(TshirtSizeTotalSchema),
  })
  .openapi("LogisticsBreakdowns");

const DailyHeadcountListResponseSchema = paginatedResponse(DailyHeadcountSchema, "DailyHeadcountListResponse");
const UnsureDateListResponseSchema = paginatedResponse(UnsureDateMemberSchema, "UnsureDateListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("LogisticsError");

const summaryRoute = createRoute({
  method: "get",
  path: "/logistics/summary",
  tags: ["Logistics"],
  summary: "Get the logistics dashboard rollup",
  description:
    "Logistics dashboard rollup. `year` scopes SAP totals, ticket/vehicle-pass gaps, and unsure-date counts. buildWeekCount, confirmedBuildWeek, strikeCrewCount, and peakAttendance come from active-year views (build_week_headcount / strike_crew_headcount / daily_headcount) and are not filtered by the requested year. Requires the logistics:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().openapi({
        description:
          "Camp year for SAP, ticket/vehicle-pass gaps, and unsure-date counts. Does not filter active-year view fields (build-week, strike, peak attendance).",
      }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: LogisticsSummarySchema } }, description: "Logistics summary" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const headcountRoute = createRoute({
  method: "get",
  path: "/logistics/headcount",
  tags: ["Logistics"],
  summary: "List daily headcount",
  description: "Daily presence + dietary counts for the org's active camp year. Requires the logistics:read scope.",
  security: [{ apiKey: [] }],
  request: { query: z.object({ ...paginationQuery }) },
  responses: {
    200: {
      content: { "application/json": { schema: DailyHeadcountListResponseSchema } },
      description: "Daily headcount rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const breakdownsRoute = createRoute({
  method: "get",
  path: "/logistics/breakdowns",
  tags: ["Logistics"],
  summary: "Get the logistics breakdown views",
  description:
    "RV amperage totals, shelter-type distribution, and t-shirt size totals for the org's active camp year. Requires the logistics:read scope.",
  security: [{ apiKey: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: LogisticsBreakdownsSchema } },
      description: "Logistics breakdowns",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const unsureDatesRoute = createRoute({
  method: "get",
  path: "/logistics/unsure-dates",
  tags: ["Logistics"],
  summary: "List members missing travel dates",
  description: "Attending members with no arrival or departure date. Requires the logistics:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: UnsureDateListResponseSchema } },
      description: "Members missing dates",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const logisticsRouter = new OpenAPIHono();

// Org-level (ADR-086): admin dashboard rollups — the key acts as the camp, no member token.
logisticsRouter.use("*", ...withApiKey());

logisticsRouter.openapi(summaryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "logistics:read");
  const { year } = c.req.valid("query");
  const summary = await getLogisticsSummary(orgId, year);
  return c.json(summary, 200);
});

logisticsRouter.openapi(headcountRoute, async (c) => {
  const { orgId } = requireApiScope(c, "logistics:read");
  const { limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listDailyHeadcount(orgId, { limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data, nextCursor: page.nextCursor }, 200);
});

logisticsRouter.openapi(breakdownsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "logistics:read");
  const [rvAmperage, shelterTypes, tshirtSizes] = await Promise.all([
    getRvAmperageTotals(orgId),
    getShelterTypeDistribution(orgId),
    getTshirtSizeTotals(orgId),
  ]);
  return c.json({ rvAmperage, shelterTypes, tshirtSizes }, 200);
});

logisticsRouter.openapi(unsureDatesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "logistics:read");
  const { year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listUnsureDateMembers(orgId, { year, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data, nextCursor: page.nextCursor }, 200);
});
