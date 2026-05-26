import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { bikeInventory } from "@/lib/drizzle/schema/schema";

const BIKE_STATUSES = ["available", "rented", "maintenance", "retired"] as const;

const updateBikeSchema = z.object({
  status: z.enum(BIKE_STATUSES).optional(),
  notes: z.string().max(500).optional().nullable(),
});

/**
 * PATCH /api/admin/bikes/:id
 * Updates a bike's status or notes.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;
    const body = await request.json();
    const validated = updateBikeSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    // Verify bike exists
    const existing = await db.query.bikeInventory.findFirst({
      columns: { id: true },
      where: and(eq(bikeInventory.id, id), eq(bikeInventory.orgId, orgId)),
    });
    if (!existing) return apiError("Bike not found", 404);

    const updates: Partial<typeof bikeInventory.$inferInsert> = { updatedAt: new Date().toISOString() };
    if (validated.data.status !== undefined) updates.status = validated.data.status;
    if (validated.data.notes !== undefined) updates.notes = validated.data.notes;

    // If marking as available, clear the current renter
    if (validated.data.status === "available") {
      updates.currentRenterId = null;
    }

    await db.update(bikeInventory).set(updates).where(eq(bikeInventory.id, id));

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "admin/bikes/[id]" });
    const message = err instanceof Error ? err.message : "Failed to update bike";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/admin/bikes/:id
 * Removes a bike from fleet inventory.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const orgId = user.orgId;

    // Verify bike exists and isn't rented
    const bike = await db.query.bikeInventory.findFirst({
      columns: { id: true, status: true },
      where: and(eq(bikeInventory.id, id), eq(bikeInventory.orgId, orgId)),
    });
    if (!bike) return apiError("Bike not found", 404);
    if (bike.status === "rented") return apiError("Cannot remove a bike that is currently rented", 409);

    await db.delete(bikeInventory).where(eq(bikeInventory.id, id));

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "admin/bikes/[id]" });
    const message = err instanceof Error ? err.message : "Failed to remove bike";
    return apiError(message, 500);
  }
}
