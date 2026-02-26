import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const checkOutSchema = z.object({
  checkinId: z.string().uuid(),
});

/**
 * POST /api/admin/checkin/checkout
 * Checks out a member by setting checked_out_at on their open check-in record.
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    // Verify admin role
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = checkOutSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const { checkinId } = validated.data;
    const serviceClient = createServiceClient();

    // Verify the check-in exists and hasn't been checked out
    const { data: checkin } = await serviceClient
      .from("checkin_log")
      .select("id, checked_out_at")
      .eq("id", checkinId)
      .single();

    if (!checkin) return apiError("Check-in record not found", 404);
    if (checkin.checked_out_at) return apiError("Already checked out", 409);

    const checkedOutAt = new Date().toISOString();
    const { error: updateError } = await serviceClient
      .from("checkin_log")
      .update({ checked_out_at: checkedOutAt })
      .eq("id", checkinId);

    if (updateError) throw updateError;

    return apiSuccess({ success: true, checkedOutAt });
  } catch (err) {
    logError(err, { action: "admin/checkin/checkout" });
    const message = err instanceof Error ? err.message : "Failed to check out member";
    return apiError(message, 500);
  }
}
