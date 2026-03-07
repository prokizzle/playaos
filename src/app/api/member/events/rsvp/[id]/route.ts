import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { summerCampRsvps } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * DELETE /api/member/events/rsvp/:id
 * Cancels an RSVP. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: rsvpId } = await params;

    await db
      .update(summerCampRsvps)
      .set({ status: "cancelled", updatedAt: new Date().toISOString() })
      .where(and(eq(summerCampRsvps.id, rsvpId), eq(summerCampRsvps.userId, user.id)));

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/events/rsvp" });
    return apiError("Failed to cancel RSVP", 500);
  }
}
