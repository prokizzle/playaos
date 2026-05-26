import type { NextRequest } from "next/server";

import { INVENTORY_CONDITIONS, isValidConditionTransition } from "@playa-os/portal-data/contracts/inventory";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { inventoryAuditLogs, inventoryItems, inventoryTransactions } from "@/lib/drizzle/schema/schema";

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { searchParams } = new URL(request.url);
    const location = searchParams.get("location");

    if (!location) {
      return apiError("location (UUID) is required", 400);
    }
    if (!z.string().uuid().safeParse(location).success) {
      return apiError("location must be a valid UUID", 400);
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
        il.slug AS location,
        i.quantity_on_hand,
        i.quantity_needed,
        i.condition_status,
        i.packing_priority,
        i.load_last,
        a.audited_at AS last_audited_at,
        a.audited_by AS last_audited_by
      FROM inventory_items i
      JOIN inventory_locations il ON il.id = i.location_id AND il.org_id = ${user.orgId}::uuid
      LEFT JOIN LATERAL (
        SELECT al.audited_at, al.audited_by
        FROM inventory_audit_logs al
        WHERE al.item_id = i.id
        ORDER BY al.audited_at DESC
        LIMIT 1
      ) a ON true
      WHERE i.location_id = ${location}::uuid
        AND i.org_id = ${user.orgId}::uuid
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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = auditItemSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { itemId, actualCount, conditionStatus, notes } = validated.data;
    const orgId = user.orgId;

    const item = await db.query.inventoryItems.findFirst({
      columns: { id: true, quantityOnHand: true, conditionStatus: true },
      where: and(eq(inventoryItems.id, itemId), eq(inventoryItems.orgId, orgId)),
    });

    if (!item) {
      return apiError("Item not found", 404);
    }

    // Validate condition transition before any writes (enum already validated by Zod)
    if (conditionStatus && conditionStatus !== item.conditionStatus) {
      if (item.conditionStatus && !isValidConditionTransition(item.conditionStatus, conditionStatus)) {
        return apiError(`Invalid condition transition from '${item.conditionStatus}' to '${conditionStatus}'`, 400);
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
    if (actualCount !== item.quantityOnHand) {
      updates.quantityOnHand = actualCount;
    }

    // Apply validated condition update
    if (conditionStatus && conditionStatus !== item.conditionStatus) {
      updates.conditionStatus = conditionStatus;
    }

    // Keep inventory item updates + transaction log + audit log atomic.
    await db.transaction(async (tx) => {
      if (actualCount !== item.quantityOnHand) {
        const adjustmentQty = Math.abs(actualCount - item.quantityOnHand);
        await tx.insert(inventoryTransactions).values({
          itemId,
          transactionType: "adjustment",
          quantity: adjustmentQty,
          previousQuantity: item.quantityOnHand,
          newQuantity: actualCount,
          notes: notes || `Audit adjustment: ${item.quantityOnHand} → ${actualCount}`,
          performedBy: user.id,
          orgId,
        });
      }

      await tx.update(inventoryItems).set(updates).where(eq(inventoryItems.id, itemId));

      await tx.insert(inventoryAuditLogs).values({
        itemId,
        quantityOnHand: actualCount,
        notes: notes || null,
        auditedBy: user.id,
        orgId,
      });
    });

    return apiSuccess({
      success: true,
      action: "audit_submitted",
      quantityAdjusted: actualCount !== item.quantityOnHand,
      conditionChanged: conditionStatus !== undefined && conditionStatus !== item.conditionStatus,
    });
  } catch (err) {
    logError(err, { action: "admin/inventory/audit" });
    return apiError("Failed to submit audit result", 500);
  }
}
