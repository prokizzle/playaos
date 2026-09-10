import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getYearFinanceSummary } from "@playa-os/db";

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
