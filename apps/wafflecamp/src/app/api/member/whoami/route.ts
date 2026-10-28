import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";

/**
 * GET /api/member/whoami
 * Returns the user's role and status for client-side routing decisions.
 * Used by mobile app to determine which UI flow to show.
 */
export async function GET(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (!playaosAuth && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    if (resolveBackend("members") === "playaos") {
      const member = await (
        playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
      ).members.getById("me");
      if (!member) return apiError("Profile not found", 404);
      return apiSuccess({
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
        status: member.status,
        profilePhotoUrl: member.profilePhotoPath,
      });
    }
    if (!supabase) return apiError("Unauthorized", 401);

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, name, email, role, status, profile_photo_path")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return apiError("Profile not found", 404);
    }

    return apiSuccess({
      id: profile.id,
      name: profile.name,
      email: profile.email,
      role: profile.role, // applicant, member, admin
      status: profile.status, // pending, invite_sent, interviewed, approved, rejected, waitlisted
      profilePhotoUrl: profile.profile_photo_path,
    });
  } catch (error) {
    logError(error, { action: "member/whoami" });
    return apiError("Failed to fetch user info", 500);
  }
}
