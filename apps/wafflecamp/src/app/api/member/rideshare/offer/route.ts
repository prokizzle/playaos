import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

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
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = createOfferSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const d = validated.data;

    const { data, error: insertError } = await supabase
      .from("rideshare_offers")
      .insert({
        driver_id: user.id,
        year: new Date().getFullYear(),
        departure_city: d.departureCity,
        departure_state: d.departureState ?? null,
        departure_date: d.departureDate,
        departure_time: d.departureTime ?? null,
        destination: d.destination,
        seats_available: d.seatsAvailable,
        seats_total: d.seatsTotal,
        cargo_space: d.cargoSpace ?? null,
        vehicle_description: d.vehicleDescription ?? null,
        has_vehicle_pass: d.hasVehiclePass,
        notes: d.notes ?? null,
      })
      .select("id")
      .single();

    if (insertError) {
      return apiError("Failed to create ride offer", 500);
    }

    return apiSuccess({ id: data.id }, 201);
  } catch (error) {
    logError(error, { action: "member/rideshare/offer" });
    return apiError("Failed to create ride offer", 500);
  }
}
