import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

/**
 * DELETE /api/member/bikes/:id
 * Cancels a bike rental reservation. Only the rental owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: rentalId } = await params;

    // RLS ensures member_id = auth.uid(), but update only non-terminal statuses
    const { error: updateError } = await supabase
      .from("bike_rentals")
      .update({ status: "cancelled" })
      .eq("id", rentalId)
      .eq("member_id", user.id)
      .not("status", "in", '("returned","cancelled","checked_out")')
      .select("id");

    if (updateError) {
      return apiError("Failed to cancel reservation", 500);
    }

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/bikes" });
    return apiError("Failed to cancel reservation", 500);
  }
}
