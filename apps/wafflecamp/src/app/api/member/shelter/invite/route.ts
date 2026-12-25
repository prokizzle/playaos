import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

const inviteSchema = z.object({
  shelterId: z.string().uuid(),
  inviteeUserId: z.string().uuid(),
});

/**
 * POST /api/member/shelter/invite
 * Invites a member to a shelter. Only the shelter owner can invite.
 * Validates capacity and checks for existing assignment.
 */
export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = inviteSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId, inviteeUserId } = validated.data;
    if (resolveBackend("shelters") === "playaos") {
      await (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).shelters.invite(
        user.id,
        shelterId,
        inviteeUserId,
      );
      return apiSuccess({ success: true }, 201);
    }
    const serviceClient = createServiceClient();

    // Verify caller owns this shelter
    const { data: shelter } = await serviceClient
      .from("shelters")
      .select("id, owner_user_id, max_occupants, shelter_assignments(count)")
      .eq("id", shelterId)
      .single();

    if (!shelter) return apiError("Shelter not found", 404);
    if (shelter.owner_user_id !== user.id) {
      return apiError("Only the shelter owner can send invitations", 403);
    }

    // Check capacity
    const currentOccupants = shelter.shelter_assignments?.[0]?.count || 0;
    if (currentOccupants >= (shelter.max_occupants ?? 1)) {
      return apiError("Shelter is at capacity", 409);
    }

    // Check if invitee is already assigned or invited
    const { data: existing } = await serviceClient
      .from("shelter_assignments")
      .select("id, status")
      .eq("shelter_id", shelterId)
      .eq("user_id", inviteeUserId)
      .single();

    if (existing) {
      const msg =
        (existing as Record<string, unknown>).status === "invited"
          ? "Already invited"
          : "Already assigned to this shelter";
      return apiError(msg, 409);
    }

    // Insert invitation (invited_by may not be in generated types yet)
    const { error: insertError } = await (
      serviceClient.from("shelter_assignments") as unknown as {
        insert: (data: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      }
    ).insert({
      shelter_id: shelterId,
      user_id: inviteeUserId,
      is_owner: false,
      status: "invited",
      invited_by: user.id,
    });

    if (insertError) throw insertError;

    return apiSuccess({ success: true }, 201);
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    logError(err, { action: "member/shelter/invite" });
    const message = err instanceof Error ? err.message : "Failed to invite member";
    return apiError(message, 500);
  }
}
