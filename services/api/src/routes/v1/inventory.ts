import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getInventoryItemById, listInventoryItems } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const INVENTORY_CATEGORIES = [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "swag",
  "tools",
  "safety",
  "decor",
  "other",
] as const;

const InventoryLocationSchema = z
  .object({ id: z.string(), name: z.string(), slug: z.string() })
  .openapi("InventoryLocation");

const InventoryItemSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    category: z.enum(INVENTORY_CATEGORIES),
    quantityOnHand: z.number().int(),
    quantityNeeded: z.number().int().nullable(),
    unitCost: z.string().nullable(),
    purchaseUrl: z.string().nullable(),
    notes: z.string().nullable(),
    year: z.number().int().nullable(),
    conditionStatus: z.string().nullable(),
    packingPriority: z.number().int().nullable(),
    loadLast: z.boolean().nullable(),
    usageCategory: z.string().nullable(),
    location: InventoryLocationSchema.nullable(),
  })
  .openapi("InventoryItem");

const InventoryItemListResponseSchema = paginatedResponse(InventoryItemSchema, "InventoryItemListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("InventoryError");

const inventoryItemIdParam = z.object({ id: z.string().uuid().openapi({ description: "Inventory item ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/inventory/items",
  tags: ["Inventory"],
  summary: "List inventory items",
  description: "Returns camp-owned gear with quantities and storage location. Requires the inventory:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      category: z.enum(INVENTORY_CATEGORIES).optional().openapi({ description: "Filter by category" }),
      locationId: z.string().uuid().optional().openapi({ description: "Filter by storage location" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: InventoryItemListResponseSchema } },
      description: "List of inventory items",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/inventory/items/{id}",
  tags: ["Inventory"],
  summary: "Get an inventory item",
  description: "Requires the inventory:read scope.",
  security: [{ apiKey: [] }],
  request: { params: inventoryItemIdParam },
  responses: {
    200: { content: { "application/json": { schema: InventoryItemSchema } }, description: "Inventory item" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Inventory item not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const inventoryRouter = new OpenAPIHono();

// Org-level (ADR-086): camp inventory, not per-member data — no member token.
inventoryRouter.use("*", ...withApiKey());

function serializeInventoryItem(row: NonNullable<Awaited<ReturnType<typeof getInventoryItemById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    description: row.description,
    category: row.category,
    quantityOnHand: row.quantityOnHand,
    quantityNeeded: row.quantityNeeded,
    unitCost: row.unitCost,
    purchaseUrl: row.purchaseUrl,
    notes: row.notes,
    year: row.year,
    conditionStatus: row.conditionStatus,
    packingPriority: row.packingPriority,
    loadLast: row.loadLast,
    usageCategory: row.usageCategory,
    location: row.inventoryLocation,
  };
}

inventoryRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "inventory:read");
  const { category, locationId, year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listInventoryItems(orgId, { category, locationId, year, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeInventoryItem), nextCursor: page.nextCursor }, 200);
});

inventoryRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "inventory:read");
  const { id } = c.req.valid("param");
  const item = await getInventoryItemById(id, orgId);
  if (!item) throw new NotFoundError("Inventory item", id);
  return c.json(serializeInventoryItem(item), 200);
});
