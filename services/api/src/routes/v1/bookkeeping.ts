import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getAnnualYearFinanceSummary,
  getEventExportPreviewCounts,
  getEventFinanceSummary,
  getExportPreviewCounts,
  listCampYearsWithCounts,
} from "@playa-os/db";
import { getActiveYear, getPlanningYear } from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";

import {
  eventIdField,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequiredYearedEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const YearFinanceSummarySchema = z
  .object({
    year: z.number().int(),
    eventId: eventIdField,
    revenue: z.string(),
    paymentCount: z.number().int(),
    budgetTotal: z.string(),
    budgetSpent: z.string(),
    vendorPaid: z.string(),
    vendorOutstanding: z.string(),
    vendorCount: z.number().int(),
    memberCount: z.number().int(),
  })
  .openapi("YearFinanceSummary");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("BookkeepingError");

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

const CampYearWithCountsSchema = z
  .object({
    year: z.number().int(),
    status: z.enum(["planning", "active", "finalized"]),
    startedAt: z.string().nullable(),
    finalizedAt: z.string().nullable(),
    rolledFromYear: z.number().int().nullable(),
    lessonsLearned: z.string().nullable(),
    createdAt: z.string().nullable(),
    orgId: z.string(),
    memberCount: z.number().int(),
    dateCount: z.number().int(),
  })
  .openapi("CampYearWithCounts");

const ExportPreviewSchema = z
  .object({
    year: z.number().int().nullable(),
    eventId: eventIdField,
    memberCount: z.number().int(),
    menuCount: z.number().int(),
    shelterCount: z.number().int(),
  })
  .openapi("BookkeepingExportPreview");

const summaryRoute = createRoute({
  method: "get",
  path: "/bookkeeping/summary",
  tags: ["Bookkeeping"],
  summary: "Get an event's or camp year's financial summary",
  description: `Dues revenue, budget totals, vendor spend, and member count. Requires \`eventId\` or \`year\`; neither is 400. An event totals its own dues lines, budget items and vendor payments, and counts its confirmed participants as members. ${SCOPE_NOTE} Requires the bookkeeping:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: YearFinanceSummarySchema } }, description: "Financial summary" },
    ...scopedErrors,
  },
});

const yearsRoute = createRoute({
  method: "get",
  path: "/bookkeeping/years",
  tags: ["Bookkeeping"],
  summary: "List camp years with member/date counts",
  description:
    "Every camp year for the org with its status plus per-year member and important-date counts. Requires the bookkeeping:read scope.",
  security: [{ apiKey: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(CampYearWithCountsSchema) }) } },
      description: "Camp years",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const exportPreviewRoute = createRoute({
  method: "get",
  path: "/bookkeeping/export-preview",
  tags: ["Bookkeeping"],
  summary: "Preview counts for the ops-binder export",
  description: `Member, menu and shelter counts. An event counts its participations, menu items and shelters. With neither param, the org's operational year, resolved like a year-only request; null counts when the org has no camp year. ${SCOPE_NOTE} Requires the bookkeeping:read scope.`,
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: ExportPreviewSchema } }, description: "Export preview counts" },
    ...scopedErrors,
  },
});

export const bookkeepingRouter = new OpenAPIHono();

// Org-level (ADR-086): camp finances, not per-member data — no member token.
bookkeepingRouter.use("*", ...withApiKey());

/** Money fields leave the API as decimal strings, as on the annual path. */
const money = (value: number | string) => String(Number(value));

bookkeepingRouter.openapi(
  summaryRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "bookkeeping:read");
    const scope = await resolveRequiredYearedEventScope(orgId, c.req.valid("query"));
    if (scope.kind === "event") {
      const summary = await getEventFinanceSummary(orgId, scope.event.id);
      return c.json(
        {
          year: scope.year,
          eventId: scope.event.id,
          revenue: money(summary?.duesCollected ?? 0),
          paymentCount: summary?.duesPaymentCount ?? 0,
          budgetTotal: money(summary?.budgeted ?? 0),
          budgetSpent: money(summary?.spent ?? 0),
          vendorPaid: money(summary?.vendorPaid ?? 0),
          vendorOutstanding: money(summary?.vendorOutstanding ?? 0),
          vendorCount: summary?.vendorsWithPayments ?? 0,
          memberCount: summary?.confirmedParticipants ?? 0,
        },
        200,
      );
    }
    // Annual scope: the year has no event, so only rows with no event count (playa-0i3qp.11.3.22).
    const summary = await getAnnualYearFinanceSummary(orgId, scope.year);
    return c.json(
      {
        ...summary,
        eventId: null,
        revenue: String(summary.revenue),
        budgetTotal: String(summary.budgetTotal),
        budgetSpent: String(summary.budgetSpent),
        vendorPaid: String(summary.vendorPaid),
        vendorOutstanding: String(summary.vendorOutstanding),
      },
      200,
    );
  },
  rejectInvalidScopeParams,
);

bookkeepingRouter.openapi(yearsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "bookkeeping:read");
  // The DB column is text with a CHECK; narrow it to the lifecycle enum.
  const rows = (await listCampYearsWithCounts(orgId)).map((row) => ({
    ...row,
    status: row.status as "planning" | "active" | "finalized",
  }));
  return c.json({ data: rows }, 200);
});

/**
 * The export preview's default year: the active camp year, else the planning one. A finalized year
 * is never an operational default, so an org with neither previews nothing (playa-0i3qp.11.5.8).
 */
async function exportPreviewDefaultYear(orgId: string): Promise<number | null> {
  return (await getActiveYear(orgId))?.year ?? (await getPlanningYear(orgId))?.year ?? null;
}

bookkeepingRouter.openapi(
  exportPreviewRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "bookkeeping:read");
    const { year, eventId } = c.req.valid("query");
    const requestedYear = year ?? (eventId ? undefined : await exportPreviewDefaultYear(orgId));
    if (requestedYear === null) {
      return c.json({ year: null, eventId: null, memberCount: 0, menuCount: 0, shelterCount: 0 }, 200);
    }
    const scope = await resolveYearedEventScope(orgId, { year: requestedYear, eventId });
    if (scope.kind === "event") {
      const counts = await getEventExportPreviewCounts(orgId, scope.event.id);
      return c.json({ year: scope.year, eventId: scope.event.id, ...counts }, 200);
    }
    return c.json({ year: scope.year, eventId: null, ...(await getExportPreviewCounts(orgId, scope.year)) }, 200);
  },
  rejectInvalidScopeParams,
);
