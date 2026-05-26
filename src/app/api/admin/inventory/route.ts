import type { NextRequest } from "next/server";

import {
  INVENTORY_CATEGORIES,
  INVENTORY_CONDITIONS,
  isValidConditionTransition,
} from "@playa-os/portal-data/contracts/inventory";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { inventoryItems, inventoryTransactions } from "@/lib/drizzle/schema/schema";

const updateConditionSchema = z.object({
  itemId: z.string().min(1, "itemId is required"),
  action: z.literal("update_condition"),
  conditionStatus: z.enum(INVENTORY_CONDITIONS, { message: `Must be one of: ${INVENTORY_CONDITIONS.join(", ")}` }),
  notes: z.string().optional(),
});

const updatePackingSchema = z.object({
  itemId: z.string().min(1, "itemId is required"),
  action: z.literal("update_packing"),
  packingPriority: z.number().int().min(1).max(100).optional(),
  loadLast: z.boolean().optional(),
});

const inventoryActionSchema = z.discriminatedUnion("action", [updateConditionSchema, updatePackingSchema]);

/**
 * GET /api/admin/inventory
 * Returns inventory items with condition/packing info.
 * Query params:
 *   - category: filter by category
 *   - location: filter by location
 *   - condition: filter by condition_status
 *   - sort: sort field (default: packing_priority)
 *   - limit: max results (default 50)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const orgId = user.orgId;
    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category");
    const location = searchParams.get("location");
    const condition = searchParams.get("condition");
    const sort = searchParams.get("sort") || "packing_priority";
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    // Build conditions
    const conditions = [eq(inventoryItems.orgId, orgId)];

    if (category && INVENTORY_CATEGORIES.includes(category as (typeof INVENTORY_CATEGORIES)[number])) {
      conditions.push(eq(inventoryItems.category, category as (typeof INVENTORY_CATEGORIES)[number]));
    }

    if (location && z.string().uuid().safeParse(location).success) {
      conditions.push(eq(inventoryItems.locationId, location));
    }

    if (condition && INVENTORY_CONDITIONS.includes(condition as (typeof INVENTORY_CONDITIONS)[number])) {
      conditions.push(eq(inventoryItems.conditionStatus, condition as (typeof INVENTORY_CONDITIONS)[number]));
    }

    const sortColumn =
      sort === "name"
        ? inventoryItems.name
        : sort === "category"
          ? inventoryItems.category
          : inventoryItems.packingPriority;

    const whereClause = and(...conditions);

    const [items, countResult] = await Promise.all([
      db
        .select({
          id: inventoryItems.id,
          name: inventoryItems.name,
          category: inventoryItems.category,
          locationId: inventoryItems.locationId,
          quantityOnHand: inventoryItems.quantityOnHand,
          quantityNeeded: inventoryItems.quantityNeeded,
          conditionStatus: inventoryItems.conditionStatus,
          packingPriority: inventoryItems.packingPriority,
          loadLast: inventoryItems.loadLast,
          usageCategory: inventoryItems.usageCategory,
          unitCost: inventoryItems.unitCost,
          purchaseUrl: inventoryItems.purchaseUrl,
          createdAt: inventoryItems.createdAt,
          updatedAt: inventoryItems.updatedAt,
        })
        .from(inventoryItems)
        .where(whereClause)
        .orderBy(asc(sortColumn))
        .limit(limit)
        .offset(offset),
      db.select({ count: sql<number>`count(*)` }).from(inventoryItems).where(whereClause),
    ]);

    const total = Number(countResult[0]?.count ?? 0);

    const transformedItems = items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      locationId: item.locationId,
      quantityOnHand: item.quantityOnHand,
      quantityNeeded: item.quantityNeeded,
      conditionStatus: item.conditionStatus,
      packingPriority: item.packingPriority,
      loadLast: item.loadLast,
      usageCategory: item.usageCategory,
      unitCost: item.unitCost,
      purchaseUrl: item.purchaseUrl,
      needToPurchase: (item.quantityNeeded ?? 0) > item.quantityOnHand,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    }));

    return apiSuccess({
      items: transformedItems,
      total,
      limit,
      offset,
    });
  } catch (err) {
    logError(err, { action: "admin/inventory" });
    return apiError("Failed to fetch inventory", 500);
  }
}

/**
 * POST /api/admin/inventory
 * Update item condition or packing priority.
 * Body:
 *   { itemId, action: "update_condition", conditionStatus, notes? }
 *   { itemId, action: "update_packing", packingPriority, loadLast? }
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const orgId = user.orgId;
    const body = await request.json();
    const validated = inventoryActionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { itemId, action } = validated.data;

    const item = await db.query.inventoryItems.findFirst({
      columns: { id: true, conditionStatus: true, packingPriority: true, loadLast: true, quantityOnHand: true },
      where: and(eq(inventoryItems.id, itemId), eq(inventoryItems.orgId, orgId)),
    });

    if (!item) {
      return apiError("Item not found", 404);
    }

    if (action === "update_condition") {
      const { conditionStatus, notes } = validated.data;

      if (item.conditionStatus && !isValidConditionTransition(item.conditionStatus, conditionStatus)) {
        return apiError(
          `Invalid condition transition from '${item.conditionStatus}' to '${conditionStatus}'. Broken items must go through repair.`,
          400,
        );
      }

      await db
        .update(inventoryItems)
        .set({ conditionStatus, updatedAt: new Date().toISOString() })
        .where(eq(inventoryItems.id, itemId));

      // Log the condition change as a transaction
      try {
        await db.insert(inventoryTransactions).values({
          itemId,
          transactionType: "adjustment",
          quantity: 0,
          previousQuantity: item.quantityOnHand,
          newQuantity: item.quantityOnHand,
          notes: notes || `Condition changed from ${item.conditionStatus} to ${conditionStatus}`,
          performedBy: user.id,
          orgId,
        });
      } catch (txError) {
        logError(txError, { action: "admin/inventory", extra: { step: "transaction_insert" } });
      }

      return apiSuccess({ success: true, action: "update_condition" });
    }

    if (action === "update_packing") {
      const { packingPriority, loadLast } = validated.data;

      const updates: Partial<typeof inventoryItems.$inferInsert> = { updatedAt: new Date().toISOString() };

      if (packingPriority !== undefined) {
        updates.packingPriority = packingPriority;
      }

      if (loadLast !== undefined) {
        updates.loadLast = loadLast;
      }

      await db.update(inventoryItems).set(updates).where(eq(inventoryItems.id, itemId));

      return apiSuccess({ success: true, action: "update_packing" });
    }

    return apiError(`Unknown action: ${action}`, 400);
  } catch (err) {
    logError(err, { action: "admin/inventory" });
    return apiError("Failed to update inventory item", 500);
  }
}
