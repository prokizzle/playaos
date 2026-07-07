import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const inviteSchema = z.object({
  shelterId: z.string().uuid(),
  inviteeUserId: z.string().uuid(),
});

/**
 * POST /api/member/shelter/invite
 * Invites a member to a shelter. Only the shelter owner can invite.
 * Validates capacity and checks for existing assignment.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = inviteSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId, inviteeUserId } = validated.data;
    const orgId = user.orgId;

    // Verify caller owns this shelter and get current occupant count
    const shelter = await dbAdmin.query.shelters.findFirst({
      columns: { id: true, ownerUserId: true, maxOccupants: true },
      where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
    });

    if (!shelter) return apiError("Shelter not found", 404);
    if (shelter.ownerUserId !== user.id) {
      return apiError("Only the shelter owner can send invitations", 403);
    }

    // Check capacity
    const occupantRows = await dbAdmin
      .select({ id: shelterAssignments.id })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));
    const currentOccupants = occupantRows.length;
    if (currentOccupants >= (shelter.maxOccupants ?? 1)) {
      return apiError("Shelter is at capacity", 409);
    }

    // Check if invitee is already assigned or invited
    const existing = await dbAdmin.query.shelterAssignments.findFirst({
      columns: { id: true, status: true },
      where: and(
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.userId, inviteeUserId),
        eq(shelterAssignments.orgId, orgId),
      ),
    });

    if (existing) {
      const msg = existing.status === "invited" ? "Already invited" : "Already assigned to this shelter";
      return apiError(msg, 409);
    }

    // Insert invitation
    await dbAdmin.insert(shelterAssignments).values({
      shelterId,
      userId: inviteeUserId,
      isOwner: false,
      status: "invited",
      invitedBy: user.id,
      orgId,
    });

    return apiSuccess({ success: true }, 201);
  } catch (err) {
    logError(err, { action: "member/shelter/invite" });
    const message = err instanceof Error ? err.message : "Failed to invite member";
    return apiError(message, 500);
  }
}
