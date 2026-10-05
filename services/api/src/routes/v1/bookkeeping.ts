import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getExportPreviewCounts,
  getOperationalCampYear,
  getYearFinanceSummary,
  listCampYearsWithCounts,
} from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const YearFinanceSummarySchema = z
  .object({
    year: z.number().int(),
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
    memberCount: z.number().int(),
    menuCount: z.number().int(),
    shelterCount: z.number().int(),
  })
  .openapi("BookkeepingExportPreview");

const summaryRoute = createRoute({
  method: "get",
  path: "/bookkeeping/summary",
  tags: ["Bookkeeping"],
  summary: "Get a camp year's financial summary",
  description:
    "Dues revenue, budget totals, vendor spend, and member count for a camp year. Requires the bookkeeping:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().openapi({ description: "Camp year" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: YearFinanceSummarySchema } }, description: "Financial summary" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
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
  description:
    "Member, menu and shelter counts for a camp year (defaults to the org's operational year). Requires the bookkeeping:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Camp year (defaults to the operational year)" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: ExportPreviewSchema } }, description: "Export preview counts" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const bookkeepingRouter = new OpenAPIHono();

// Org-level (ADR-086): camp finances, not per-member data — no member token.
bookkeepingRouter.use("*", ...withApiKey());

bookkeepingRouter.openapi(summaryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "bookkeeping:read");
  const { year } = c.req.valid("query");
  const summary = await getYearFinanceSummary(orgId, year);
  return c.json(
    {
      ...summary,
      revenue: String(summary.revenue),
      budgetTotal: String(summary.budgetTotal),
      budgetSpent: String(summary.budgetSpent),
      vendorPaid: String(summary.vendorPaid),
      vendorOutstanding: String(summary.vendorOutstanding),
    },
    200,
  );
});

bookkeepingRouter.openapi(yearsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "bookkeeping:read");
  // The DB column is text with a CHECK; narrow it to the lifecycle enum.
  const rows = (await listCampYearsWithCounts(orgId)).map((row) => ({
    ...row,
    status: row.status as "planning" | "active" | "finalized",
  }));
  return c.json({ data: rows }, 200);
});

bookkeepingRouter.openapi(exportPreviewRoute, async (c) => {
  const { orgId } = requireApiScope(c, "bookkeeping:read");
  const { year } = c.req.valid("query");
  const resolvedYear = year ?? (await getOperationalCampYear(orgId));
  if (resolvedYear === null) return c.json({ year: null, memberCount: 0, menuCount: 0, shelterCount: 0 }, 200);
  return c.json({ year: resolvedYear, ...(await getExportPreviewCounts(orgId, resolvedYear)) }, 200);
});
