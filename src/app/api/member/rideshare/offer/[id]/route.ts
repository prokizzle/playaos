import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { rideshareOffers } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * DELETE /api/member/rideshare/offer/:id
 * Cancels (deactivates) a ride offer. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: offerId } = await params;

    await db
      .update(rideshareOffers)
      .set({ isActive: false })
      .where(
        and(
          eq(rideshareOffers.id, offerId),
          eq(rideshareOffers.driverId, user.id),
          eq(rideshareOffers.orgId, user.orgId),
        ),
      );

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/rideshare/offer" });
    return apiError("Failed to cancel ride offer", 500);
  }
}
