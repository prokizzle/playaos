import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { shelters } from "@/lib/drizzle/schema/schema";

/**
 * GET /api/member/shelters?ownerId=<profileId>
 * Returns shelters owned by a given member (for the current org and year).
 * Used by the onboarding wizard's "join a shelter" path.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  const { searchParams } = new URL(request.url);
  const ownerId = searchParams.get("ownerId");

  if (!ownerId) {
    return apiError("ownerId is required", 400);
  }

  try {
    const currentYear = new Date().getFullYear();
    const orgId = user.orgId;

    const rows = await db
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
      })
      .from(shelters)
      .where(and(eq(shelters.ownerUserId, ownerId), eq(shelters.year, currentYear), eq(shelters.orgId, orgId)));

    return apiSuccess({
      shelters: rows.map((s) => ({
        id: s.id,
        name: s.name ?? null,
        shelterType: s.shelterType,
      })),
    });
  } catch (err) {
    logError(err, { action: "member/shelters", userId: user.id, extra: { orgId: user.orgId } });
    return apiError("Failed to fetch shelters", 500);
  }
}
