import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMenuItemById, listMenuItems } from "@playa-os/db";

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

const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;

const MenuIngredientSchema = z
  .object({
    id: z.string(),
    ingredient: z.string(),
    quantityPerPerson: z.string().nullable(),
    unit: z.string().nullable(),
    notes: z.string().nullable(),
  })
  .openapi("MenuIngredient");

const MenuItemSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    eventId: z.string().uuid().nullable(),
    year: z.number().int().nullable(),
    date: z.string(),
    mealType: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    isVegan: z.boolean().nullable(),
    isVegetarian: z.boolean().nullable(),
    isGlutenFree: z.boolean().nullable(),
    isActive: z.boolean().nullable(),
    perCapitaQuantity: z.string().nullable(),
    stationAssignment: z.string().nullable(),
    leadAssignment: z.string().nullable(),
    prepNotes: z.string().nullable(),
    menuIngredients: z.array(MenuIngredientSchema),
  })
  .openapi("MenuItem");

const MenuItemListResponseSchema = paginatedResponse(MenuItemSchema, "MenuItemListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("KitchenError");

const menuItemIdParam = z.object({ id: z.string().uuid().openapi({ description: "Menu item ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/kitchen/menu-items",
  tags: ["Kitchen"],
  summary: "List menu items",
  description:
    "Returns the kitchen menu/schedule with ingredients. Requires the kitchen:read scope. Scope with `eventId` or `year` (ADR-132): an event lists its menu items; a year with no event lists that year's annual menu items; a year matching several events is 409 EVENT_REQUIRED. With neither, every menu item (organization-wide).",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      date: z.string().optional().openapi({ description: "Filter by date (YYYY-MM-DD)" }),
      mealType: z.enum(MEAL_TYPES).optional().openapi({ description: "Filter by meal type" }),
      ...eventScopeQuery,
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MenuItemListResponseSchema } },
      description: "List of menu items",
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
  path: "/kitchen/menu-items/{id}",
  tags: ["Kitchen"],
  summary: "Get a menu item",
  description: "Requires the kitchen:read scope.",
  security: [{ apiKey: [] }],
  request: { params: menuItemIdParam },
  responses: {
    200: { content: { "application/json": { schema: MenuItemSchema } }, description: "Menu item" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Menu item not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const kitchenRouter = new OpenAPIHono();

// Org-level (ADR-086): menu and schedule are camp-visible — no member token.
kitchenRouter.use("*", ...withApiKey());

function serializeMenuItem(row: NonNullable<Awaited<ReturnType<typeof getMenuItemById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    eventId: row.eventId,
    year: row.year,
    date: row.date,
    mealType: row.mealType,
    name: row.name,
    description: row.description,
    isVegan: row.isVegan,
    isVegetarian: row.isVegetarian,
    isGlutenFree: row.isGlutenFree,
    isActive: row.isActive,
    perCapitaQuantity: row.perCapitaQuantity,
    stationAssignment: row.stationAssignment,
    leadAssignment: row.leadAssignment,
    prepNotes: row.prepNotes,
    menuIngredients: row.menuIngredients.map((i) => ({
      id: i.id,
      ingredient: i.ingredient,
      quantityPerPerson: i.quantityPerPerson,
      unit: i.unit,
      notes: i.notes,
    })),
  };
}

kitchenRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "kitchen:read");
    const { date, mealType, year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scope = await resolveOptionalEventIdentity(orgId, { year, eventId });
    const rows = await listMenuItems(orgId, { date, mealType, ...scope, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeMenuItem), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

kitchenRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "kitchen:read");
  const { id } = c.req.valid("param");
  const menuItem = await getMenuItemById(id, orgId);
  if (!menuItem) throw new NotFoundError("Menu item", id);
  return c.json(serializeMenuItem(menuItem), 200);
});
