import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";

/**
 * DELETE /api/member/bikes/:id
 * Cancels a bike rental reservation. Only the rental owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (resolveBackend("bikes") === "legacy" && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: rentalId } = await params;
    if (resolveBackend("bikes") === "playaos") {
      const domain = (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? ""))
        .memberBikes;
      return apiSuccess(await domain.cancelFleet(rentalId));
    }
    if (!supabase) return apiError("Unauthorized", 401);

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
    if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
    logError(error, { action: "member/bikes" });
    return apiError("Failed to cancel reservation", 500);
  }
}
