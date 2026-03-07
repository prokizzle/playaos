import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { rideshareRequests } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const createRequestSchema = z.object({
  pickupCity: z.string().min(1, "Pickup city is required"),
  pickupState: z.string().nullish(),
  preferredDate: z.string().nullish(),
  flexibleDates: z.boolean().default(true),
  passengersCount: z.number().int().min(1).default(1),
  cargoNeeds: z.string().nullish(),
  notes: z.string().nullish(),
});

/**
 * POST /api/member/rideshare/request
 * Creates a new ride request.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = createRequestSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const d = validated.data;

    const [rideRequest] = await db
      .insert(rideshareRequests)
      .values({
        passengerId: user.id,
        year: new Date().getFullYear(),
        pickupCity: d.pickupCity,
        pickupState: d.pickupState ?? null,
        preferredDate: d.preferredDate ?? null,
        flexibleDates: d.flexibleDates,
        passengersCount: d.passengersCount,
        cargoNeeds: d.cargoNeeds ?? null,
        notes: d.notes ?? null,
        orgId: user.orgId,
      })
      .returning({ id: rideshareRequests.id });

    return apiSuccess({ id: rideRequest.id }, 201);
  } catch (error) {
    logError(error, { action: "member/rideshare/request" });
    return apiError("Failed to create ride request", 500);
  }
}
