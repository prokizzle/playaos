import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";

/**
 * DELETE /api/member/events/rsvp/:id
 * Cancels an RSVP. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: rsvpId } = await params;

    const { error: updateError } = await supabase
      .from("summer_camp_rsvps")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", rsvpId)
      .eq("user_id", user.id);

    if (updateError) {
      return apiError("Failed to cancel RSVP", 500);
    }

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/events/rsvp" });
    return apiError("Failed to cancel RSVP", 500);
  }
}
