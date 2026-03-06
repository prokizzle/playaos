import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { rideshareRequests } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * DELETE /api/member/rideshare/request/:id
 * Cancels (deactivates) a ride request. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: requestId } = await params;

    await db
      .update(rideshareRequests)
      .set({ isActive: false })
      .where(
        and(
          eq(rideshareRequests.id, requestId),
          eq(rideshareRequests.passengerId, user.id),
          eq(rideshareRequests.orgId, user.orgId),
        ),
      );

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/rideshare/request" });
    return apiError("Failed to cancel ride request", 500);
  }
}
