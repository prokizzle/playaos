import { and, eq, isNull, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { menuIngredients, menuItems } from "../schema/kitchen";

type MenuItemFilters = {
  /** Filter to a specific date (YYYY-MM-DD). */
  date?: string;
  /** Filter by meal type (breakfast/lunch/dinner/snack). */
  mealType?: string;
  /** Filter to a specific year. */
  year?: number;
  /** Filter to a canonical event. */
  eventId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List menu items (kitchen schedule) with optional filters, scoped to org. */
export async function listMenuItems(orgId: string, filters: MenuItemFilters = {}) {
  const conditions: SQL[] = [eq(menuItems.orgId, orgId)];

  if (filters.date !== undefined) conditions.push(eq(menuItems.date, filters.date));
  if (filters.mealType !== undefined) conditions.push(eq(menuItems.mealType, filters.mealType));
  if (filters.year !== undefined) conditions.push(eq(menuItems.year, filters.year));
  if (filters.eventId !== undefined) conditions.push(eq(menuItems.eventId, filters.eventId));

  return dbAdmin.query.menuItems
    .findMany({
      where: and(...conditions),
      with: {
        menuIngredients: {
          where: eq(menuIngredients.orgId, orgId),
          columns: { id: true, ingredient: true, quantityPerPerson: true, unit: true, notes: true },
        },
        legacyMenuIngredients: {
          where: and(eq(menuIngredients.orgId, orgId), isNull(menuIngredients.eventId)),
          columns: { id: true, ingredient: true, quantityPerPerson: true, unit: true, notes: true },
        },
      },
      orderBy: [menuItems.date, menuItems.id],
      limit: filters.limit,
      offset: filters.offset,
    })
    .then((rows) =>
      rows.map((row) => ({
        ...row,
        menuIngredients: row.eventId === null ? row.legacyMenuIngredients : row.menuIngredients,
      })),
    );
}

/** Get a single menu item by ID, including its ingredients, scoped to org. */
export async function getMenuItemById(id: string, orgId: string) {
  return dbAdmin.query.menuItems
    .findFirst({
      where: and(eq(menuItems.id, id), eq(menuItems.orgId, orgId)),
      with: {
        menuIngredients: {
          where: eq(menuIngredients.orgId, orgId),
          columns: { id: true, ingredient: true, quantityPerPerson: true, unit: true, notes: true },
        },
        legacyMenuIngredients: {
          where: and(eq(menuIngredients.orgId, orgId), isNull(menuIngredients.eventId)),
          columns: { id: true, ingredient: true, quantityPerPerson: true, unit: true, notes: true },
        },
      },
    })
    .then(
      (row) =>
        row && {
          ...row,
          menuIngredients: row.eventId === null ? row.legacyMenuIngredients : row.menuIngredients,
        },
    );
}
