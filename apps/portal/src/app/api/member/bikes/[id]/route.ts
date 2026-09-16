import type { NextRequest } from "next/server";

import { BikeNotFoundError, cancelBikeRental } from "@playa-os/db";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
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

    await cancelBikeRental({ orgId: user.orgId, memberId: user.id, rentalId });

    return apiSuccess({ cancelled: true });
  } catch (error) {
    if (error instanceof BikeNotFoundError) {
      return apiError("Rental not found or cannot be cancelled", 404);
    }
    logError(error, { action: "member/bikes" });
    return apiError("Failed to cancel reservation", 500);
  }
}
