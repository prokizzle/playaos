import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { ridesharePassengers } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const joinRideSchema = z.object({
  offerId: z.string().uuid("Invalid offer ID"),
});

/**
 * POST /api/member/rideshare/join
 * Requests to join a ride offer as a passenger.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = joinRideSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { offerId } = validated.data;

    const [passenger] = await db
      .insert(ridesharePassengers)
      .values({
        offerId,
        passengerId: user.id,
        status: "pending",
        orgId: user.orgId,
      })
      .returning({ id: ridesharePassengers.id });

    return apiSuccess({ id: passenger.id, status: "pending" }, 201);
  } catch (err) {
    logError(err, { action: "member/rideshare/join" });
    // Unique constraint violation = already requested
    const message = err instanceof Error ? err.message : "";
    if (message.includes("23505") || message.includes("unique")) {
      return apiError("You have already requested to join this ride", 409);
    }
    return apiError("Failed to join ride", 500);
  }
}
