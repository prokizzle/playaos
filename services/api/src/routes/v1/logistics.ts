import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getEventDailyHeadcount,
  getEventLogisticsSummary,
  getEventRvAmperageTotals,
  getEventShelterTypeDistribution,
  getEventTshirtSizeTotals,
  getLogisticsSummary,
  getRvAmperageTotals,
  getShelterTypeDistribution,
  getTshirtSizeTotals,
  listDailyHeadcount,
  listEventUnsureDateMembers,
  listUnsureDateMembers,
} from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ValidationError } from "../../lib/errors";
import {
  configuredCampYear,
  eventIdField,
  eventRequired409,
  eventScopeQuery,
  type RequestEventScope,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveRequiredYearedEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const LogisticsSummarySchema = z
  .object({
    year: z.number().int(),
    eventId: eventIdField,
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
    eventId: eventIdField,
    rvAmperage: z.array(RvAmperageTotalSchema),
    shelterTypes: z.array(ShelterTypeDistributionSchema),
    tshirtSizes: z.array(TshirtSizeTotalSchema),
  })
  .openapi("LogisticsBreakdowns");

const DailyHeadcountListResponseSchema = paginatedResponse(DailyHeadcountSchema, "DailyHeadcountListResponse");
const UnsureDateListResponseSchema = paginatedResponse(UnsureDateMemberSchema, "UnsureDateListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("LogisticsError");

/** Error responses shared by every event-scoped logistics read (ADR-132). */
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
  "Scope with `eventId` or `year` (ADR-132). An event outside the organization is 404, a year that disagrees with `eventId` is 400, and a year matching several events fails with 409 EVENT_REQUIRED. A year with no event reads the annual data.";
const ACTIVE_VIEW_NOTE =
  "With neither param, the org's active camp year, resolved like `year=<active year>`: its single event reads that event, several events are 409 EVENT_REQUIRED. The annual path covers only the active camp year: any other year with no event is 400.";

const summaryRoute = createRoute({
  method: "get",
  path: "/logistics/summary",
  tags: ["Logistics"],
  summary: "Get the logistics dashboard rollup",
  description: `Logistics dashboard rollup. Requires \`eventId\` or \`year\`. An event reads every figure from its own projections (build window, strike window, daily headcount, SAP and attendee gaps). On the annual path \`year\` scopes SAP totals, ticket/vehicle-pass gaps, and unsure-date counts, while buildWeekCount, confirmedBuildWeek, strikeCrewCount, and peakAttendance come from active-year views and are not filtered by the requested year. ${SCOPE_NOTE} Requires the logistics:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: LogisticsSummarySchema } }, description: "Logistics summary" },
    ...scopedErrors,
  },
});

const headcountRoute = createRoute({
  method: "get",
  path: "/logistics/headcount",
  tags: ["Logistics"],
  summary: "List daily headcount",
  description: `Daily presence + dietary counts. An event reads its own daily headcount projection. ${ACTIVE_VIEW_NOTE} ${SCOPE_NOTE} Requires the logistics:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object({ ...eventScopeQuery, ...paginationQuery }) },
  responses: {
    200: {
      content: { "application/json": { schema: DailyHeadcountListResponseSchema } },
      description: "Daily headcount rows",
    },
    ...scopedErrors,
  },
});

const breakdownsRoute = createRoute({
  method: "get",
  path: "/logistics/breakdowns",
  tags: ["Logistics"],
  summary: "Get the logistics breakdown views",
  description: `RV amperage totals, shelter-type distribution, and t-shirt size totals. An event reads its own shelters and confirmed attendees. ${ACTIVE_VIEW_NOTE} ${SCOPE_NOTE} Requires the logistics:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: LogisticsBreakdownsSchema } },
      description: "Logistics breakdowns",
    },
    ...scopedErrors,
  },
});

const unsureDatesRoute = createRoute({
  method: "get",
  path: "/logistics/unsure-dates",
  tags: ["Logistics"],
  summary: "List members missing travel dates",
  description: `Attending members with no arrival or departure date. An event lists its confirmed, attending participants (\`id\` is the participation id). With neither param, the configured camp year (its event, or its annual rows). ${SCOPE_NOTE} Requires the logistics:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object({ ...eventScopeQuery, ...paginationQuery }) },
  responses: {
    200: {
      content: { "application/json": { schema: UnsureDateListResponseSchema } },
      description: "Members missing dates",
    },
    ...scopedErrors,
  },
});

export const logisticsRouter = new OpenAPIHono();

// Org-level (ADR-086): admin dashboard rollups — the key acts as the camp, no member token.
logisticsRouter.use("*", ...withApiKey());

/**
 * Scope for a route backed by an active-year view. Neither param defaults to the active camp year
 * and resolves it like `?year=<active>` (ADR-132 rule 2): one event reads that event, several are
 * 409 EVENT_REQUIRED, none keeps the annual views. With no active year configured the views are
 * empty, so the annual read stands. A year-only request with no event must be the active camp
 * year, since the views hold no other. The event path reads only event-keyed projections, so an
 * undated event needs no `year`.
 */
async function resolveActiveViewScope(
  orgId: string,
  params: { year?: number; eventId?: string },
): Promise<RequestEventScope | undefined> {
  if (params.year === undefined && params.eventId === undefined) {
    const configured = await configuredCampYear(orgId);
    return configured === null ? undefined : resolveRequestEventScope(orgId, { year: configured });
  }
  const scope = await resolveRequestEventScope(orgId, params);
  if (scope.kind === "annual" && (await configuredCampYear(orgId)) !== scope.year) {
    throw new ValidationError(
      `Year ${scope.year} has no event and is not the active camp year; annual logistics views cover only the active year`,
      { year: "Not the active camp year" },
    );
  }
  return scope;
}

/** Drop the projection's event id so event rows match the published row shape. */
function withoutEventId<T extends { eventId: string }>({ eventId: _eventId, ...row }: T) {
  return row;
}

logisticsRouter.openapi(
  summaryRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "logistics:read");
    const scope = await resolveRequiredYearedEventScope(orgId, c.req.valid("query"));
    if (scope.kind === "event") {
      const summary = await getEventLogisticsSummary(orgId, scope.event.id, scope.year);
      return c.json({ ...summary, eventId: scope.event.id }, 200);
    }
    return c.json({ ...(await getLogisticsSummary(orgId, scope.year)), eventId: null }, 200);
  },
  rejectInvalidScopeParams,
);

logisticsRouter.openapi(
  headcountRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "logistics:read");
    const { limit, cursor, ...scopeParams } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scope = await resolveActiveViewScope(orgId, scopeParams);
    if (scope?.kind === "event") {
      const days = (await getEventDailyHeadcount(orgId, scope.event.id)).map(withoutEventId);
      return c.json(paginate(days.slice(offset, offset + limit + 1), limit, offset), 200);
    }
    const rows = await listDailyHeadcount(orgId, { limit: limit + 1, offset });
    return c.json(paginate(rows, limit, offset), 200);
  },
  rejectInvalidScopeParams,
);

logisticsRouter.openapi(
  breakdownsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "logistics:read");
    const scope = await resolveActiveViewScope(orgId, c.req.valid("query"));
    if (scope?.kind === "event") {
      const eventId = scope.event.id;
      const [rvAmperage, shelterTypes, tshirtSizes] = await Promise.all([
        getEventRvAmperageTotals(orgId, eventId),
        getEventShelterTypeDistribution(orgId, eventId),
        getEventTshirtSizeTotals(orgId, eventId),
      ]);
      return c.json(
        {
          eventId,
          rvAmperage: rvAmperage.map(withoutEventId),
          shelterTypes: shelterTypes.map(withoutEventId),
          tshirtSizes: tshirtSizes.map(withoutEventId),
        },
        200,
      );
    }
    const [rvAmperage, shelterTypes, tshirtSizes] = await Promise.all([
      getRvAmperageTotals(orgId),
      getShelterTypeDistribution(orgId),
      getTshirtSizeTotals(orgId),
    ]);
    return c.json({ eventId: null, rvAmperage, shelterTypes, tshirtSizes }, 200);
  },
  rejectInvalidScopeParams,
);

logisticsRouter.openapi(
  unsureDatesRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "logistics:read");
    const { year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Neither param reads the configured camp year: member_camp_years has no event_id, so an
    // every-year read would list an event year's annual mirror as annual (playa-0i3qp.11.100).
    const scope = await resolveYearedEventScope(orgId, { year, eventId });
    if (scope.kind === "event") {
      const rows = await listEventUnsureDateMembers(orgId, scope.event.id, { limit: limit + 1, offset });
      return c.json(
        paginate(
          rows.map((row) => ({ ...row, year: scope.year })),
          limit,
          offset,
        ),
        200,
      );
    }
    const rows = await listUnsureDateMembers(orgId, { year: scope.year, limit: limit + 1, offset });
    return c.json(paginate(rows, limit, offset), 200);
  },
  rejectInvalidScopeParams,
);
