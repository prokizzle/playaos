import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const respondSchema = z.object({
  assignmentId: z.string().uuid(),
  accept: z.boolean(),
});

/**
 * POST /api/member/shelter/respond
 * Accepts or declines a shelter invitation.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = respondSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const { assignmentId, accept } = validated.data;
    const serviceClient = createServiceClient();

    // Verify assignment belongs to user and is an invitation
    const { data: assignment } = await serviceClient
      .from("shelter_assignments")
      .select("id, status, user_id")
      .eq("id", assignmentId)
      .eq("user_id", user.id)
      .single();

    if (!assignment) return apiError("Invitation not found", 404);
    if ((assignment as Record<string, unknown>).status !== "invited") {
      return apiError("This is not a pending invitation", 400);
    }

    if (accept) {
      const { error: updateError } = await serviceClient
        .from("shelter_assignments")
        .update({ status: "confirmed" })
        .eq("id", assignmentId);
      if (updateError) throw updateError;
    } else {
      const { error: deleteError } = await serviceClient.from("shelter_assignments").delete().eq("id", assignmentId);
      if (deleteError) throw deleteError;
    }

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/shelter/respond" });
    const message = err instanceof Error ? err.message : "Failed to respond to invitation";
    return apiError(message, 500);
  }
}
