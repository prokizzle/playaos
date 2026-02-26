import type { NextRequest } from "next/server";

import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { INVENTORY_CONDITIONS, INVENTORY_LOCATIONS, isValidConditionTransition } from "@/lib/contracts/inventory";
import { db } from "@/lib/drizzle";
import { inventoryAuditLogs, inventoryItems, inventoryTransactions } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const auditItemSchema = z.object({
  itemId: z.string().min(1, "itemId is required"),
  actualCount: z.number().int("actualCount must be an integer").min(0, "actualCount must be a non-negative integer"),
  conditionStatus: z.enum(INVENTORY_CONDITIONS).optional(),
  notes: z.string().optional(),
});

/**
 * GET /api/admin/inventory/audit
 * Returns items at a location with audit progress info.
 * Query params:
 *   - location: required - filter by location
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
    const location = searchParams.get("location");

    if (!location || !INVENTORY_LOCATIONS.includes(location as (typeof INVENTORY_LOCATIONS)[number])) {
      return apiError(`location is required. Must be one of: ${INVENTORY_LOCATIONS.join(", ")}`, 400);
    }

    // Single query: items + latest audit per item via LEFT JOIN LATERAL
    const rows = await db.execute<{
      id: string;
      name: string;
      category: string;
      location: string;
      quantity_on_hand: number;
      quantity_needed: number | null;
      condition_status: string | null;
      packing_priority: number | null;
      load_last: boolean | null;
      last_audited_at: string | null;
      last_audited_by: string | null;
    }>(sql`
      SELECT
        i.id,
        i.name,
        i.category,
        i.location,
        i.quantity_on_hand,
        i.quantity_needed,
        i.condition_status,
        i.packing_priority,
        i.load_last,
        a.audited_at AS last_audited_at,
        a.audited_by AS last_audited_by
      FROM inventory_items i
      LEFT JOIN LATERAL (
        SELECT al.audited_at, al.audited_by
        FROM inventory_audit_logs al
        WHERE al.item_id = i.id
        ORDER BY al.audited_at DESC
        LIMIT 1
      ) a ON true
      WHERE i.location = ${location}
      ORDER BY i.packing_priority ASC NULLS LAST
    `);

    const items = rows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      location: row.location,
      quantityOnHand: row.quantity_on_hand,
      quantityNeeded: row.quantity_needed,
      conditionStatus: row.condition_status,
      packingPriority: row.packing_priority,
      loadLast: row.load_last,
      lastAuditedAt: row.last_audited_at,
      lastAuditedBy: row.last_audited_by,
    }));

    const auditedCount = items.filter((item) => item.lastAuditedAt !== null).length;

    return apiSuccess({
      items,
      location,
      totalItems: items.length,
      auditedCount,
    });
  } catch (err) {
    logError(err, { action: "admin/inventory/audit" });
    return apiError("Failed to fetch audit items", 500);
  }
}

/**
 * POST /api/admin/inventory/audit
 * Submit audit result for one item.
 * Body: { itemId, actualCount, conditionStatus?, notes? }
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
    const validated = auditItemSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { itemId, actualCount, conditionStatus, notes } = validated.data;

    const { data: item, error: fetchError } = await supabase
      .from("inventory_items")
      .select("id, quantity_on_hand, condition_status")
      .eq("id", itemId)
      .single();

    if (fetchError || !item) {
      return apiError("Item not found", 404);
    }

    // Validate condition transition before any writes (enum already validated by Zod)
    if (conditionStatus && conditionStatus !== item.condition_status) {
      if (item.condition_status && !isValidConditionTransition(item.condition_status, conditionStatus)) {
        return apiError(`Invalid condition transition from '${item.condition_status}' to '${conditionStatus}'`, 400);
      }
    }

    const updates: {
      updatedAt: string;
      quantityOnHand?: number;
      conditionStatus?: (typeof INVENTORY_CONDITIONS)[number];
    } = {
      updatedAt: new Date().toISOString(),
    };

    // Handle quantity adjustment
    if (actualCount !== item.quantity_on_hand) {
      updates.quantityOnHand = actualCount;
    }

    // Apply validated condition update
    if (conditionStatus && conditionStatus !== item.condition_status) {
      updates.conditionStatus = conditionStatus;
    }

    // Keep inventory item updates + transaction log + audit log atomic.
    await db.transaction(async (tx) => {
      if (actualCount !== item.quantity_on_hand) {
        const adjustmentQty = Math.abs(actualCount - item.quantity_on_hand);
        await tx.insert(inventoryTransactions).values({
          itemId,
          transactionType: "adjustment",
          quantity: adjustmentQty,
          previousQuantity: item.quantity_on_hand,
          newQuantity: actualCount,
          notes: notes || `Audit adjustment: ${item.quantity_on_hand} → ${actualCount}`,
          performedBy: user.id,
        });
      }

      await tx.update(inventoryItems).set(updates).where(eq(inventoryItems.id, itemId));

      await tx.insert(inventoryAuditLogs).values({
        itemId,
        quantityOnHand: actualCount,
        notes: notes || null,
        auditedBy: user.id,
      });
    });

    return apiSuccess({
      success: true,
      action: "audit_submitted",
      quantityAdjusted: actualCount !== item.quantity_on_hand,
      conditionChanged: conditionStatus !== undefined && conditionStatus !== item.condition_status,
    });
  } catch (err) {
    logError(err, { action: "admin/inventory/audit" });
    return apiError("Failed to submit audit result", 500);
  }
}
