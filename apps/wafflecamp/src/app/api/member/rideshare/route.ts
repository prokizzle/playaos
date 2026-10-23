import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

/**
 * GET /api/member/rideshare
 * Returns active ride offers and requests for the current year.
 */
export async function GET(request: NextRequest) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const year = new Date().getFullYear();

    const [offersRes, requestsRes] = await Promise.all([
      supabase
        .from("rideshare_offers")
        .select("*, driver:profiles!driver_id(name, profile_photo_path)")
        .eq("year", year)
        .eq("is_active", true)
        .order("departure_date"),
      supabase
        .from("rideshare_requests")
        .select("*, passenger:profiles!passenger_id(name, profile_photo_path)")
        .eq("year", year)
        .eq("is_active", true)
        .order("preferred_date"),
    ]);

    if (offersRes.error) throw offersRes.error;
    if (requestsRes.error) throw requestsRes.error;

    const offers = (offersRes.data ?? []).map((o) => ({
      id: o.id,
      driverId: o.driver_id,
      driverName: o.driver?.name ?? "Unknown",
      driverPhoto: o.driver?.profile_photo_path ?? null,
      departureCity: o.departure_city,
      departureState: o.departure_state,
      departureDate: o.departure_date,
      departureTime: o.departure_time,
      destination: o.destination,
      seatsAvailable: o.seats_available,
      seatsTotal: o.seats_total,
      cargoSpace: o.cargo_space,
      vehicleDescription: o.vehicle_description,
      hasVehiclePass: o.has_vehicle_pass,
      notes: o.notes,
      isOwner: o.driver_id === user.id,
    }));

    const requests = (requestsRes.data ?? []).map((r) => ({
      id: r.id,
      passengerId: r.passenger_id,
      passengerName: r.passenger?.name ?? "Unknown",
      passengerPhoto: r.passenger?.profile_photo_path ?? null,
      pickupCity: r.pickup_city,
      pickupState: r.pickup_state,
      preferredDate: r.preferred_date,
      flexibleDates: r.flexible_dates,
      passengersCount: r.passengers_count,
      cargoNeeds: r.cargo_needs,
      notes: r.notes,
      isOwner: r.passenger_id === user.id,
    }));

    return apiSuccess({ offers, requests, year });
  } catch (error) {
    logError(error, { action: "member/rideshare" });
    return apiError("Failed to fetch rideshare data", 500);
  }
}
