import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const joinShelterSchema = z.object({
  shelterId: z.string().uuid(),
});

/**
 * POST /api/member/shelter/join
 * Joins an existing shelter. Checks capacity before adding a pending assignment.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = joinShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId } = validated.data;
    const orgId = user.orgId;

    // Check shelter exists and get occupants
    const shelter = await dbAdmin.query.shelters.findFirst({
      columns: { id: true, maxOccupants: true },
      where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
    });

    if (!shelter) return apiError("Shelter not found", 404);

    const occupantRows = await dbAdmin
      .select({ id: shelterAssignments.id })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));
    const currentOccupants = occupantRows.length;
    const maxOccupants = shelter.maxOccupants ?? 1;
    if (currentOccupants >= maxOccupants) {
      return apiError("Shelter is at capacity", 409);
    }

    // Check if already assigned
    const existing = await dbAdmin.query.shelterAssignments.findFirst({
      columns: { id: true },
      where: and(
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.userId, user.id),
        eq(shelterAssignments.orgId, orgId),
      ),
    });

    if (existing) return apiError("Already assigned to this shelter", 409);

    await dbAdmin.insert(shelterAssignments).values({
      shelterId,
      userId: user.id,
      isOwner: false,
      status: "pending",
      orgId,
    });

    return apiSuccess({ success: true }, 201);
  } catch (err) {
    logError(err, { action: "member/shelter/join" });
    const message = err instanceof Error ? err.message : "Failed to join shelter";
    return apiError(message, 500);
  }
}
