import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { actorSeesDrafts } from "@playa-os/portal-data/org/event-writable";
import { leaveShelter, type ShelterMembershipErrorCode } from "@playa-os/portal-data/shelters/membership";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

const leaveShelterSchema = z.object({ assignmentId: z.string().uuid() });

const SHELTER_ERROR_STATUS: Record<ShelterMembershipErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  read_only: 403,
  conflict: 409,
  internal: 500,
};

/** POST /api/member/shelter/leave — the member leaves their shelter (PLA-1260). */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const validated = leaveShelterSchema.safeParse(await request.json());
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const result = await leaveShelter({
      db: dbAdmin,
      orgId: user.orgId,
      hideDrafts: !actorSeesDrafts(user),
      userId: user.id,
      assignmentId: validated.data.assignmentId,
    });
    if (!result.ok) return apiError(result.error, SHELTER_ERROR_STATUS[result.code]);
    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/shelter/leave" });
    return apiError(err instanceof Error ? err.message : "Failed to leave shelter", 500);
  }
}
