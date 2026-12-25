import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

const joinShelterSchema = z.object({
  shelterId: z.string().uuid(),
});

/**
 * POST /api/member/shelter/join
 * Joins an existing shelter. Checks capacity before adding a pending assignment.
 */
export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = joinShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId } = validated.data;
    if (resolveBackend("shelters") === "playaos") {
      await (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).shelters.join(
        user.id,
        shelterId,
      );
      return apiSuccess({ success: true }, 201);
    }
    const serviceClient = createServiceClient();

    // Check shelter exists and has capacity
    const { data: shelter } = await serviceClient
      .from("shelters")
      .select("id, max_occupants, shelter_assignments(count)")
      .eq("id", shelterId)
      .single();

    if (!shelter) return apiError("Shelter not found", 404);

    const currentOccupants = shelter.shelter_assignments?.[0]?.count || 0;
    const maxOccupants = shelter.max_occupants ?? 1;
    if (currentOccupants >= maxOccupants) {
      return apiError("Shelter is at capacity", 409);
    }

    // Check if already assigned
    const { data: existing } = await serviceClient
      .from("shelter_assignments")
      .select("id")
      .eq("shelter_id", shelterId)
      .eq("user_id", user.id)
      .single();

    if (existing) return apiError("Already assigned to this shelter", 409);

    const { error: insertError } = await serviceClient.from("shelter_assignments").insert({
      shelter_id: shelterId,
      user_id: user.id,
      is_owner: false,
      status: "pending",
    });

    if (insertError) throw insertError;

    return apiSuccess({ success: true }, 201);
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    logError(err, { action: "member/shelter/join" });
    const message = err instanceof Error ? err.message : "Failed to join shelter";
    return apiError(message, 500);
  }
}
