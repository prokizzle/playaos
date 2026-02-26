import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import {
  INVENTORY_CATEGORIES,
  INVENTORY_CONDITIONS,
  INVENTORY_LOCATIONS,
  isValidConditionTransition,
} from "@/lib/contracts/inventory";
import { logError } from "@/lib/errors/logger";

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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category");
    const location = searchParams.get("location");
    const condition = searchParams.get("condition");
    const sort = searchParams.get("sort") || "packing_priority";
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = parseInt(searchParams.get("offset") || "0", 10);

    let query = supabase.from("inventory_items").select(
      `
        id,
        name,
        category,
        location,
        quantity_on_hand,
        quantity_needed,
        condition_status,
        packing_priority,
        load_last,
        usage_category,
        unit_cost,
        purchase_url,
        created_at,
        updated_at
      `,
      { count: "exact" },
    );

    if (category && INVENTORY_CATEGORIES.includes(category as (typeof INVENTORY_CATEGORIES)[number])) {
      query = query.eq("category", category as (typeof INVENTORY_CATEGORIES)[number]);
    }

    if (location && INVENTORY_LOCATIONS.includes(location as (typeof INVENTORY_LOCATIONS)[number])) {
      query = query.eq("location", location as (typeof INVENTORY_LOCATIONS)[number]);
    }

    if (condition && INVENTORY_CONDITIONS.includes(condition as (typeof INVENTORY_CONDITIONS)[number])) {
      query = query.eq("condition_status", condition as (typeof INVENTORY_CONDITIONS)[number]);
    }

    const sortColumn = sort === "name" ? "name" : sort === "category" ? "category" : "packing_priority";
    query = query.order(sortColumn, { ascending: true, nullsFirst: false });

    query = query.range(offset, offset + limit - 1);

    const { data: items, error: queryError, count } = await query;

    if (queryError) {
      throw queryError;
    }

    const transformedItems = (items || []).map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      location: item.location,
      quantityOnHand: item.quantity_on_hand,
      quantityNeeded: item.quantity_needed,
      conditionStatus: item.condition_status,
      packingPriority: item.packing_priority,
      loadLast: item.load_last,
      usageCategory: item.usage_category,
      unitCost: item.unit_cost,
      purchaseUrl: item.purchase_url,
      needToPurchase: (item.quantity_needed ?? 0) > item.quantity_on_hand,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    }));

    return apiSuccess({
      items: transformedItems,
      total: count || 0,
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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = inventoryActionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { itemId, action } = validated.data;

    const { data: item, error: fetchError } = await supabase
      .from("inventory_items")
      .select("id, condition_status, packing_priority, load_last, quantity_on_hand")
      .eq("id", itemId)
      .single();

    if (fetchError || !item) {
      return apiError("Item not found", 404);
    }

    if (action === "update_condition") {
      const { conditionStatus, notes } = validated.data;

      if (item.condition_status && !isValidConditionTransition(item.condition_status, conditionStatus)) {
        return apiError(
          `Invalid condition transition from '${item.condition_status}' to '${conditionStatus}'. Broken items must go through repair.`,
          400,
        );
      }

      const { error: updateError } = await supabase
        .from("inventory_items")
        .update({ condition_status: conditionStatus, updated_at: new Date().toISOString() })
        .eq("id", itemId);

      if (updateError) {
        throw updateError;
      }

      // Log the condition change as a transaction
      const { error: txError } = await supabase.from("inventory_transactions").insert({
        item_id: itemId,
        transaction_type: "adjustment",
        quantity: 0,
        previous_quantity: item.quantity_on_hand,
        new_quantity: item.quantity_on_hand,
        notes: notes || `Condition changed from ${item.condition_status} to ${conditionStatus}`,
        performed_by: user.id,
      });

      if (txError) {
        logError(txError, { action: "admin/inventory", extra: { step: "transaction_insert" } });
      }

      return apiSuccess({ success: true, action: "update_condition" });
    }

    if (action === "update_packing") {
      const { packingPriority, loadLast } = validated.data;

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

      if (packingPriority !== undefined) {
        updates.packing_priority = packingPriority;
      }

      if (loadLast !== undefined) {
        updates.load_last = loadLast;
      }

      const { error: updateError } = await supabase.from("inventory_items").update(updates).eq("id", itemId);

      if (updateError) {
        throw updateError;
      }

      return apiSuccess({ success: true, action: "update_packing" });
    }

    return apiError(`Unknown action: ${action}`, 400);
  } catch (err) {
    logError(err, { action: "admin/inventory" });
    return apiError("Failed to update inventory item", 500);
  }
}
