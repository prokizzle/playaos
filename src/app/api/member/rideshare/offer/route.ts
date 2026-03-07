import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { rideshareOffers } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const createOfferSchema = z.object({
  departureCity: z.string().min(1, "Departure city is required"),
  departureState: z.string().nullish(),
  departureDate: z.string().min(1, "Departure date is required"),
  departureTime: z.string().nullish(),
  destination: z.string().default("Black Rock City"),
  seatsAvailable: z.number().int().min(0),
  seatsTotal: z.number().int().min(1),
  cargoSpace: z.string().nullish(),
  vehicleDescription: z.string().nullish(),
  hasVehiclePass: z.boolean().default(false),
  notes: z.string().nullish(),
});

/**
 * POST /api/member/rideshare/offer
 * Creates a new ride offer.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = createOfferSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const d = validated.data;

    const [offer] = await db
      .insert(rideshareOffers)
      .values({
        driverId: user.id,
        year: new Date().getFullYear(),
        departureCity: d.departureCity,
        departureState: d.departureState ?? null,
        departureDate: d.departureDate,
        departureTime: d.departureTime ?? null,
        destination: d.destination,
        seatsAvailable: d.seatsAvailable,
        seatsTotal: d.seatsTotal,
        cargoSpace: d.cargoSpace ?? null,
        vehicleDescription: d.vehicleDescription ?? null,
        hasVehiclePass: d.hasVehiclePass,
        notes: d.notes ?? null,
        orgId: user.orgId,
      })
      .returning({ id: rideshareOffers.id });

    return apiSuccess({ id: offer.id }, 201);
  } catch (error) {
    logError(error, { action: "member/rideshare/offer" });
    return apiError("Failed to create ride offer", 500);
  }
}
