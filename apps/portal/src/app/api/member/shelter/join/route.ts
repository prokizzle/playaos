import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { actorSeesDrafts } from "@playa-os/portal-data/org/event-writable";
import { joinShelter, type ShelterMembershipErrorCode } from "@playa-os/portal-data/shelters/membership";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

const joinShelterSchema = z.object({ shelterId: z.string().uuid() });

const SHELTER_ERROR_STATUS: Record<ShelterMembershipErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  read_only: 403,
  conflict: 409,
  internal: 500,
};

/** POST /api/member/shelter/join — the member requests to join a shelter (PLA-1260). */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const validated = joinShelterSchema.safeParse(await request.json());
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const result = await joinShelter({
      db: dbAdmin,
      orgId: user.orgId,
      hideDrafts: !actorSeesDrafts(user),
      userId: user.id,
      shelterId: validated.data.shelterId,
    });
    if (!result.ok) return apiError(result.error, SHELTER_ERROR_STATUS[result.code]);
    return apiSuccess({ success: true }, 201);
  } catch (err) {
    logError(err, { action: "member/shelter/join" });
    return apiError(err instanceof Error ? err.message : "Failed to join shelter", 500);
  }
}
