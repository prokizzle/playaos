import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { summerCampTaskSignups } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * DELETE /api/member/events/task-signup/:id
 * Cancels a task signup. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: signupId } = await params;

    await db
      .delete(summerCampTaskSignups)
      .where(and(eq(summerCampTaskSignups.id, signupId), eq(summerCampTaskSignups.userId, user.id)));

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/events/task-signup" });
    return apiError("Failed to cancel task signup", 500);
  }
}
