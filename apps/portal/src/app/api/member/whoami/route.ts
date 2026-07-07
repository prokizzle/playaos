import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

/**
 * GET /api/member/whoami
 * Returns the user's role and status for client-side routing decisions.
 * Used by mobile app to determine which UI flow to show.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;

    const profile = await dbAdmin.query.profiles.findFirst({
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
