import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getBudgetItemById, listBudgetItems } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveOptionalEventIdentity,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const BUDGET_CATEGORIES = [
  "infrastructure",
  "kitchen",
  "entertainment",
  "sanitation",
  "power",
  "water",
  "supplies",
  "transportation",
  "contingency",
  "other",
] as const;

const BudgetItemSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    eventId: z.string().nullable(),
    category: z.enum(BUDGET_CATEGORIES),
    description: z.string(),
    estimatedAmount: z.string(),
    actualAmount: z.string().nullable(),
    vendorId: z.string().nullable(),
    notes: z.string().nullable(),
    year: z.number().int().nullable(),
  })
  .openapi("BudgetItem");

const BudgetItemListResponseSchema = paginatedResponse(BudgetItemSchema, "BudgetItemListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("BudgetError");

const budgetItemIdParam = z.object({ id: z.string().uuid().openapi({ description: "Budget item ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/budget/items",
  tags: ["Budget"],
  summary: "List budget items",
  description:
    "Returns budget line items (estimated vs actual). Requires the budget:read scope. Scope with `eventId` or `year` (ADR-132): an event lists its budget items; a year with no event lists that year's annual budget items; a year matching several events is 409 EVENT_REQUIRED. With neither, every budget item (organization-wide).",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      category: z.enum(BUDGET_CATEGORIES).optional().openapi({ description: "Filter by category" }),
      ...eventScopeQuery,
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: BudgetItemListResponseSchema } },
      description: "List of budget items",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/budget/items/{id}",
  tags: ["Budget"],
  summary: "Get a budget item",
  description: "Requires the budget:read scope.",
  security: [{ apiKey: [] }],
  request: { params: budgetItemIdParam },
  responses: {
    200: { content: { "application/json": { schema: BudgetItemSchema } }, description: "Budget item" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Budget item not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const budgetRouter = new OpenAPIHono();

// Org-level (ADR-086): camp finances, not per-member data — no member token.
budgetRouter.use("*", ...withApiKey());

function serializeBudgetItem(row: NonNullable<Awaited<ReturnType<typeof getBudgetItemById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    eventId: row.eventId,
    category: row.category,
    description: row.description,
    estimatedAmount: row.estimatedAmount,
    actualAmount: row.actualAmount,
    vendorId: row.vendorId,
    notes: row.notes,
    year: row.year,
  };
}

budgetRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "budget:read");
    const { category, year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scope = await resolveOptionalEventIdentity(orgId, { year, eventId });
    const rows = await listBudgetItems(orgId, { category, ...scope, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeBudgetItem), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

budgetRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "budget:read");
  const { id } = c.req.valid("param");
  const item = await getBudgetItemById(id, orgId);
  if (!item) throw new NotFoundError("Budget item", id);
  return c.json(serializeBudgetItem(item), 200);
});
