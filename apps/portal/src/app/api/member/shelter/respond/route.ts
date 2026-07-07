import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const respondSchema = z.object({
  assignmentId: z.string().uuid(),
  accept: z.boolean(),
});

/**
 * POST /api/member/shelter/respond
 * Accepts or declines a shelter invitation.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = respondSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { assignmentId, accept } = validated.data;
    const orgId = user.orgId;

    // Verify assignment belongs to user and is an invitation
    const assignment = await dbAdmin.query.shelterAssignments.findFirst({
      columns: { id: true, status: true, userId: true },
      where: and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.userId, user.id),
        eq(shelterAssignments.orgId, orgId),
      ),
    });

    if (!assignment) return apiError("Invitation not found", 404);
    if (assignment.status !== "invited") {
      return apiError("This is not a pending invitation", 400);
    }

    if (accept) {
      await dbAdmin
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));
    } else {
      await dbAdmin
        .delete(shelterAssignments)
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));
    }

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/shelter/respond" });
    const message = err instanceof Error ? err.message : "Failed to respond to invitation";
    return apiError(message, 500);
  }
}
