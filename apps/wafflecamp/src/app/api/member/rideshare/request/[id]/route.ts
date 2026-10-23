import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

/**
 * DELETE /api/member/rideshare/request/:id
 * Cancels (deactivates) a ride request. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: requestId } = await params;

    // RLS ensures passenger_id = auth.uid()
    const { error: updateError } = await supabase
      .from("rideshare_requests")
      .update({ is_active: false })
      .eq("id", requestId)
      .eq("passenger_id", user.id);

    if (updateError) {
      return apiError("Failed to cancel ride request", 500);
    }

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/rideshare/request" });
    return apiError("Failed to cancel ride request", 500);
  }
}
