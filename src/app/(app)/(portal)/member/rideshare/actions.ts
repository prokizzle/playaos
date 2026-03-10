"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { rideshareOffers, ridesharePassengers, rideshareRequests } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createRideOffer(userId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const data = {
        driverId: userId,
        year: new Date().getFullYear(),
        departureCity: formData.get("departure_city") as string,
        departureState: (formData.get("departure_state") as string) || null,
        departureDate: formData.get("departure_date") as string,
        departureTime: (formData.get("departure_time") as string) || null,
        destination: (formData.get("destination") as string) || "Black Rock City",
        seatsAvailable: parseInt(formData.get("seats_available") as string, 10),
        seatsTotal: parseInt(formData.get("seats_total") as string, 10),
        cargoSpace: (formData.get("cargo_space") as string) || null,
        vehicleDescription: (formData.get("vehicle_description") as string) || null,
        hasVehiclePass: formData.get("has_vehicle_pass") === "on",
        notes: (formData.get("notes") as string) || null,
        orgId,
      };

      await db.insert(rideshareOffers).values(data);

      invalidate.memberRideshare();
      track(userId, EVENTS.RIDE_OFFER_CREATED);
    },
    { action: "createRideOffer" },
  );
}

export async function createRideRequest(userId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const data = {
        passengerId: userId,
        year: new Date().getFullYear(),
        pickupCity: formData.get("pickup_city") as string,
        pickupState: (formData.get("pickup_state") as string) || null,
        preferredDate: (formData.get("preferred_date") as string) || null,
        flexibleDates: formData.get("flexible_dates") === "on",
        passengersCount: parseInt(formData.get("passengers_count") as string, 10) || 1,
        cargoNeeds: (formData.get("cargo_needs") as string) || null,
        notes: (formData.get("notes") as string) || null,
        orgId,
      };

      await db.insert(rideshareRequests).values(data);

      invalidate.memberRideshare();
      track(userId, EVENTS.RIDE_REQUEST_CREATED);
    },
    { action: "createRideRequest" },
  );
}

export async function requestToJoinRide(offerId: string, passengerId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db.insert(ridesharePassengers).values({
        offerId,
        passengerId,
        status: "pending",
        orgId,
      });

      invalidate.memberRideshare();
      track(passengerId, EVENTS.RIDE_JOIN_REQUESTED, { offerId });
    },
    { action: "requestToJoinRide" },
  );
}

export async function cancelRideOffer(offerId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db
        .update(rideshareOffers)
        .set({ isActive: false })
        .where(and(eq(rideshareOffers.id, offerId), eq(rideshareOffers.orgId, orgId)));

      invalidate.memberRideshare();
    },
    { action: "cancelRideOffer" },
  );
}

export async function cancelRideRequest(requestId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db
        .update(rideshareRequests)
        .set({ isActive: false })
        .where(and(eq(rideshareRequests.id, requestId), eq(rideshareRequests.orgId, orgId)));

      invalidate.memberRideshare();
    },
    { action: "cancelRideRequest" },
  );
}
