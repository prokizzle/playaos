import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

const joinRideSchema = z.object({
  offerId: z.string().uuid("Invalid offer ID"),
});

/**
 * POST /api/member/rideshare/join
 * Requests to join a ride offer as a passenger.
 */
export async function POST(request: NextRequest) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = joinRideSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { offerId } = validated.data;

    const { data, error: insertError } = await supabase
      .from("rideshare_passengers")
      .insert({
        offer_id: offerId,
        passenger_id: user.id,
        status: "pending",
      })
      .select("id")
      .single();

    if (insertError) {
      // Unique constraint violation = already requested
      if (insertError.code === "23505") {
        return apiError("You have already requested to join this ride", 409);
      }
      return apiError("Failed to join ride", 500);
    }

    return apiSuccess({ id: data.id, status: "pending" }, 201);
  } catch (error) {
    logError(error, { action: "member/rideshare/join" });
    return apiError("Failed to join ride", 500);
  }
}
