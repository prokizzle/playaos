import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { bikeRentals } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, notInArray } from "drizzle-orm";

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

    const [updated] = await dbAdmin
      .update(bikeRentals)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(bikeRentals.id, rentalId),
          eq(bikeRentals.memberId, user.id),
          notInArray(bikeRentals.status, ["returned", "cancelled", "checked_out"]),
        ),
      )
      .returning({ id: bikeRentals.id });

    if (!updated) {
      return apiError("Rental not found or cannot be cancelled", 404);
    }

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/bikes" });
    return apiError("Failed to cancel reservation", 500);
  }
}
