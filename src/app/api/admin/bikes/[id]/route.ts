import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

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
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const body = await request.json();
    const validated = updateBikeSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const serviceClient = createServiceClient();

    // Verify bike exists
    const { data: existing } = await serviceClient.from("bike_inventory").select("id").eq("id", id).single();
    if (!existing) return apiError("Bike not found", 404);

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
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
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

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
