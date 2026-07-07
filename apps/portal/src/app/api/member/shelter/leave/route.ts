import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const leaveShelterSchema = z.object({
  assignmentId: z.string().uuid(),
});

/**
 * POST /api/member/shelter/leave
 * Leaves a shelter. Prevents the owner from leaving.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = leaveShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { assignmentId } = validated.data;
    const orgId = user.orgId;

    // Check assignment belongs to user and isn't owner
    const assignment = await dbAdmin.query.shelterAssignments.findFirst({
      columns: { id: true, isOwner: true },
      where: and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.userId, user.id),
        eq(shelterAssignments.orgId, orgId),
      ),
    });

    if (!assignment) return apiError("Assignment not found", 404);
    if (assignment.isOwner) return apiError("Owners cannot leave their shelter", 403);

    await dbAdmin
      .delete(shelterAssignments)
      .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/shelter/leave" });
    const message = err instanceof Error ? err.message : "Failed to leave shelter";
    return apiError(message, 500);
  }
}
