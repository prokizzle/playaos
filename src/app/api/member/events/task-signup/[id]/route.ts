import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

/**
 * DELETE /api/member/events/task-signup/:id
 * Cancels a task signup. Only the owner can cancel.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: signupId } = await params;

    const { error: deleteError } = await supabase
      .from("summer_camp_task_signups")
      .delete()
      .eq("id", signupId)
      .eq("user_id", user.id);

    if (deleteError) {
      return apiError("Failed to cancel task signup", 500);
    }

    return apiSuccess({ cancelled: true });
  } catch (error) {
    logError(error, { action: "member/events/task-signup" });
    return apiError("Failed to cancel task signup", 500);
  }
}
