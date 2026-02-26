"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function createRideOffer(userId: string, formData: FormData) {
  const supabase = await createClient();

  const data = {
    driver_id: userId,
    year: new Date().getFullYear(),
    departure_city: formData.get("departure_city") as string,
    departure_state: formData.get("departure_state") as string,
    departure_date: formData.get("departure_date") as string,
    departure_time: (formData.get("departure_time") as string) || null,
    destination: (formData.get("destination") as string) || "Black Rock City",
    seats_available: parseInt(formData.get("seats_available") as string, 10),
    seats_total: parseInt(formData.get("seats_total") as string, 10),
    cargo_space: formData.get("cargo_space") as string,
    vehicle_description: formData.get("vehicle_description") as string,
    has_vehicle_pass: formData.get("has_vehicle_pass") === "on",
    notes: formData.get("notes") as string,
  };

  const { error } = await supabase.from("rideshare_offers").insert(data);

  if (error) {
    logError(error, { action: "createRideOffer" });
    return { error: error.message };
  }

  invalidate.memberRideshare();
  track(userId, EVENTS.RIDE_OFFER_CREATED);
  return { success: true };
}

export async function createRideRequest(userId: string, formData: FormData) {
  const supabase = await createClient();

  const data = {
    passenger_id: userId,
    year: new Date().getFullYear(),
    pickup_city: formData.get("pickup_city") as string,
    pickup_state: formData.get("pickup_state") as string,
    preferred_date: (formData.get("preferred_date") as string) || null,
    flexible_dates: formData.get("flexible_dates") === "on",
    passengers_count: parseInt(formData.get("passengers_count") as string, 10) || 1,
    cargo_needs: formData.get("cargo_needs") as string,
    notes: formData.get("notes") as string,
  };

  const { error } = await supabase.from("rideshare_requests").insert(data);

  if (error) {
    logError(error, { action: "createRideRequest" });
    return { error: error.message };
  }

  invalidate.memberRideshare();
  track(userId, EVENTS.RIDE_REQUEST_CREATED);
  return { success: true };
}

export async function requestToJoinRide(offerId: string, passengerId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("rideshare_passengers").insert({
    offer_id: offerId,
    passenger_id: passengerId,
    status: "pending",
  });

  if (error) {
    logError(error, { action: "requestToJoinRide" });
    return { error: error.message };
  }

  invalidate.memberRideshare();
  track(passengerId, EVENTS.RIDE_JOIN_REQUESTED, { offerId });
  return { success: true };
}

export async function cancelRideOffer(offerId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("rideshare_offers").update({ is_active: false }).eq("id", offerId);

  if (error) {
    logError(error, { action: "cancelRideOffer" });
    return { error: error.message };
  }

  invalidate.memberRideshare();
  return { success: true };
}

export async function cancelRideRequest(requestId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("rideshare_requests").update({ is_active: false }).eq("id", requestId);

  if (error) {
    logError(error, { action: "cancelRideRequest" });
    return { error: error.message };
  }

  invalidate.memberRideshare();
  return { success: true };
}
