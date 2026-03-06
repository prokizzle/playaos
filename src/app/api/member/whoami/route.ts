import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/whoami
 * Returns the user's role and status for client-side routing decisions.
 * Used by mobile app to determine which UI flow to show.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const orgId = user.orgId;

    const profile = await db.query.profiles.findFirst({
      columns: { id: true, name: true, email: true, role: true, status: true, profilePhotoPath: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
    });

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    return apiSuccess({
      id: profile.id,
      name: profile.name,
      email: profile.email,
      role: profile.role, // applicant, member, admin, super_admin
      status: profile.status, // pending, invite_sent, interviewed, approved, rejected, waitlisted
      profilePhotoUrl: profile.profilePhotoPath,
    });
  } catch (error) {
    logError(error, { action: "member/whoami" });
    return apiError("Failed to fetch user info", 500);
  }
}
