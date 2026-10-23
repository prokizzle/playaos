"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createClient } from "@/lib/supabase/server";

export async function createRideOffer(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Rideshare");
      const user = await requireAuth();
      const supabase = await createClient();

      const data = {
        driver_id: user.id,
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
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberRideshare();
      track(user.id, EVENTS.RIDE_OFFER_CREATED);
    },
    { action: "createRideOffer" },
  );
}

export async function createRideRequest(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Rideshare");
      const user = await requireAuth();
      const supabase = await createClient();

      const data = {
        passenger_id: user.id,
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
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberRideshare();
      track(user.id, EVENTS.RIDE_REQUEST_CREATED);
    },
    { action: "createRideRequest" },
  );
}

export async function requestToJoinRide(offerId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Rideshare");
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("rideshare_passengers").insert({
        offer_id: offerId,
        passenger_id: user.id,
        status: "pending",
      });

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberRideshare();
      track(user.id, EVENTS.RIDE_JOIN_REQUESTED, { offerId });
    },
    { action: "requestToJoinRide" },
  );
}

export async function cancelRideOffer(offerId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Rideshare");
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("rideshare_offers").update({ is_active: false }).eq("id", offerId);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberRideshare();
    },
    { action: "cancelRideOffer" },
  );
}

export async function cancelRideRequest(requestId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Rideshare");
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("rideshare_requests").update({ is_active: false }).eq("id", requestId);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberRideshare();
    },
    { action: "cancelRideRequest" },
  );
}
