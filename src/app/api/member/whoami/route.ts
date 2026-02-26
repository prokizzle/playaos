import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/whoami
 * Returns the user's role and status for client-side routing decisions.
 * Used by mobile app to determine which UI flow to show.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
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
      role: profile.role, // applicant, member, admin, super_admin
      status: profile.status, // pending, invite_sent, interviewed, approved, rejected, waitlisted
      profilePhotoUrl: profile.profile_photo_path,
    });
  } catch (error) {
    logError(error, { action: "member/whoami" });
    return apiError("Failed to fetch user info", 500);
  }
}
