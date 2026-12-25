import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

const leaveShelterSchema = z.object({
  assignmentId: z.string().uuid(),
});

/**
 * POST /api/member/shelter/leave
 * Leaves a shelter. Prevents the owner from leaving.
 */
export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = leaveShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { assignmentId } = validated.data;
    if (resolveBackend("shelters") === "playaos") {
      await (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).shelters.leave(
        user.id,
        assignmentId,
      );
      return apiSuccess({ success: true });
    }
    const serviceClient = createServiceClient();

    // Check assignment belongs to user and isn't owner
    const { data: assignment } = await serviceClient
      .from("shelter_assignments")
      .select("id, is_owner")
      .eq("id", assignmentId)
      .eq("user_id", user.id)
      .single();

    if (!assignment) return apiError("Assignment not found", 404);
    if (assignment.is_owner) return apiError("Owners cannot leave their shelter", 403);

    const { error: deleteError } = await serviceClient.from("shelter_assignments").delete().eq("id", assignmentId);

    if (deleteError) throw deleteError;

    return apiSuccess({ success: true });
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    logError(err, { action: "member/shelter/leave" });
    const message = err instanceof Error ? err.message : "Failed to leave shelter";
    return apiError(message, 500);
  }
}
