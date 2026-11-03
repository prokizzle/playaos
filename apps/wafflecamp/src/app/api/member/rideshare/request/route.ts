import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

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
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = createRequestSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const d = validated.data;

    const { data, error: insertError } = await supabase
      .from("rideshare_requests")
      .insert({
        passenger_id: user.id,
        year: new Date().getFullYear(),
        pickup_city: d.pickupCity,
        pickup_state: d.pickupState ?? null,
        preferred_date: d.preferredDate ?? null,
        flexible_dates: d.flexibleDates,
        passengers_count: d.passengersCount,
        cargo_needs: d.cargoNeeds ?? null,
        notes: d.notes ?? null,
      })
      .select("id")
      .single();

    if (insertError) {
      return apiError("Failed to create ride request", 500);
    }

    return apiSuccess({ id: data.id }, 201);
  } catch (error) {
    logError(error, { action: "member/rideshare/request" });
    return apiError("Failed to create ride request", 500);
  }
}
