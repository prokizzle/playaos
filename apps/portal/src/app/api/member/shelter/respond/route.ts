import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { actorSeesDrafts } from "@playa-os/portal-data/org/event-writable";
import { respondToInvite, type ShelterMembershipErrorCode } from "@playa-os/portal-data/shelters/membership";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

const respondSchema = z.object({ assignmentId: z.string().uuid(), accept: z.boolean() });

const SHELTER_ERROR_STATUS: Record<ShelterMembershipErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  read_only: 403,
  conflict: 409,
  internal: 500,
};

/** POST /api/member/shelter/respond — accept or decline an invitation (PLA-1260). */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const validated = respondSchema.safeParse(await request.json());
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const result = await respondToInvite({
      db: dbAdmin,
      orgId: user.orgId,
      hideDrafts: !actorSeesDrafts(user),
      userId: user.id,
      assignmentId: validated.data.assignmentId,
      accept: validated.data.accept,
    });
    if (!result.ok) return apiError(result.error, SHELTER_ERROR_STATUS[result.code]);
    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/shelter/respond" });
    return apiError(err instanceof Error ? err.message : "Failed to respond to invitation", 500);
  }
}
