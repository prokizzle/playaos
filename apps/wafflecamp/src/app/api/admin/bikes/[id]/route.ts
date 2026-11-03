import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import type { Database } from "@/types/database";

type BikeInventoryUpdate = Database["public"]["Tables"]["bike_inventory"]["Update"];

import { ContractError } from "@/lib/contracts";
import {
  assertValidBikeStatus,
  assertValidBikeStatusTransition,
  BIKE_STATUSES,
  type BikeStatus,
} from "@/lib/contracts/inventory";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const updateBikeSchema = z.object({
  status: z.enum(BIKE_STATUSES).optional(),
  notes: z.string().max(500).optional().nullable(),
});

/**
 * PATCH /api/admin/bikes/:id
 * Updates a bike's status or notes.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { id } = await params;
    const body = await request.json();
    const validated = updateBikeSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const serviceClient = createServiceClient();

    // Fetch current bike status for transition validation
    const { data: existing, error: fetchError } = await serviceClient
      .from("bike_inventory")
      .select("id, status")
      .eq("id", id)
      .single();
    if (fetchError) {
      logError(fetchError, { action: "admin/bikes.patch" });
      return apiError("Failed to fetch bike", 500);
    }
    if (!existing) return apiError("Bike not found", 404);

    // Enforce bike status transition contract
    if (validated.data.status !== undefined) {
      try {
        assertValidBikeStatus(existing.status);
        assertValidBikeStatusTransition(existing.status as BikeStatus, validated.data.status);
      } catch (e) {
        if (e instanceof ContractError) return apiError(e.message, 409);
        throw e;
      }
    }

    const updates: BikeInventoryUpdate = { updated_at: new Date().toISOString() };
    if (validated.data.status !== undefined) updates.status = validated.data.status;
    if (validated.data.notes !== undefined) updates.notes = validated.data.notes;

    // If marking as available, clear the current renter
    if (validated.data.status === "available") {
      updates.current_renter_id = null;
    }

    const { error: updateError } = await serviceClient.from("bike_inventory").update(updates).eq("id", id);
    if (updateError) throw updateError;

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
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { id } = await params;
    const serviceClient = createServiceClient();

    // Verify bike exists and isn't rented
    const { data: bike } = await serviceClient.from("bike_inventory").select("id, status").eq("id", id).single();
    if (!bike) return apiError("Bike not found", 404);
    if (bike.status === "rented") return apiError("Cannot remove a bike that is currently rented", 409);

    const { error: deleteError } = await serviceClient.from("bike_inventory").delete().eq("id", id);
    if (deleteError) throw deleteError;

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "admin/bikes/[id]" });
    const message = err instanceof Error ? err.message : "Failed to remove bike";
    return apiError(message, 500);
  }
}
