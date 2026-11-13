import type { NextRequest } from "next/server";

import { BikeNotFoundError } from "@playa-os/db";
import { cancelMemberBikeRental } from "@playa-os/portal-data/bikes/cancel-rental";
import { actorSeesDrafts } from "@playa-os/portal-data/org/event-writable";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

/**
 * DELETE /api/member/bikes/:id
 * Cancels a bike rental reservation. Only the rental owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const { id: rentalId } = await params;

    await cancelMemberBikeRental({
      orgId: user.orgId,
      memberId: user.id,
      rentalId,
      hideDrafts: !actorSeesDrafts(user),
    });

    return apiSuccess({ cancelled: true });
  } catch (error) {
    if (error instanceof BikeNotFoundError) {
      return apiError("Rental not found or cannot be cancelled", 404);
    }
    if (error instanceof EventReadOnlyError) return apiError(error.message, 403);
    logError(error, { action: "member/bikes" });
    return apiError("Failed to cancel reservation", 500);
  }
}
