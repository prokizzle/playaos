"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { rideshareOffers, ridesharePassengers, rideshareRequests } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function createRideOffer(userId: string, formData: FormData) {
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

  try {
    await db.insert(rideshareOffers).values(data);
  } catch (err) {
    logError(err, { action: "createRideOffer" });
    return { error: String(err) };
  }

  invalidate.memberRideshare();
  track(userId, EVENTS.RIDE_OFFER_CREATED);
  return { success: true };
}

export async function createRideRequest(userId: string, formData: FormData) {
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

  try {
    await db.insert(rideshareRequests).values(data);
  } catch (err) {
    logError(err, { action: "createRideRequest" });
    return { error: String(err) };
  }

  invalidate.memberRideshare();
  track(userId, EVENTS.RIDE_REQUEST_CREATED);
  return { success: true };
}

export async function requestToJoinRide(offerId: string, passengerId: string) {
  const { orgId } = await requireOrgContext();

  try {
    await db.insert(ridesharePassengers).values({
      offerId,
      passengerId,
      status: "pending",
      orgId,
    });
  } catch (err) {
    logError(err, { action: "requestToJoinRide" });
    return { error: String(err) };
  }

  invalidate.memberRideshare();
  track(passengerId, EVENTS.RIDE_JOIN_REQUESTED, { offerId });
  return { success: true };
}

export async function cancelRideOffer(offerId: string) {
  const { orgId } = await requireOrgContext();

  try {
    await db
      .update(rideshareOffers)
      .set({ isActive: false })
      .where(and(eq(rideshareOffers.id, offerId), eq(rideshareOffers.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "cancelRideOffer" });
    return { error: String(err) };
  }

  invalidate.memberRideshare();
  return { success: true };
}

export async function cancelRideRequest(requestId: string) {
  const { orgId } = await requireOrgContext();

  try {
    await db
      .update(rideshareRequests)
      .set({ isActive: false })
      .where(and(eq(rideshareRequests.id, requestId), eq(rideshareRequests.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "cancelRideRequest" });
    return { error: String(err) };
  }

  invalidate.memberRideshare();
  return { success: true };
}
