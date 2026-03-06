import type { NextRequest } from "next/server";

import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { profiles, rideshareOffers, rideshareRequests } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/rideshare
 * Returns active ride offers and requests for the current year.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const year = new Date().getFullYear();
    const orgId = user.orgId;

    const driverProfile = alias(profiles, "driver_profile");
    const passengerProfile = alias(profiles, "passenger_profile");

    const [offersRows, requestsRows] = await Promise.all([
      db
        .select({
          id: rideshareOffers.id,
          driverId: rideshareOffers.driverId,
          driverName: driverProfile.name,
          driverPhoto: driverProfile.profilePhotoPath,
          departureCity: rideshareOffers.departureCity,
          departureState: rideshareOffers.departureState,
          departureDate: rideshareOffers.departureDate,
          departureTime: rideshareOffers.departureTime,
          destination: rideshareOffers.destination,
          seatsAvailable: rideshareOffers.seatsAvailable,
          seatsTotal: rideshareOffers.seatsTotal,
          cargoSpace: rideshareOffers.cargoSpace,
          vehicleDescription: rideshareOffers.vehicleDescription,
          hasVehiclePass: rideshareOffers.hasVehiclePass,
          notes: rideshareOffers.notes,
        })
        .from(rideshareOffers)
        .leftJoin(driverProfile, eq(rideshareOffers.driverId, driverProfile.id))
        .where(
          and(eq(rideshareOffers.year, year), eq(rideshareOffers.isActive, true), eq(rideshareOffers.orgId, orgId)),
        )
        .orderBy(asc(rideshareOffers.departureDate)),

      db
        .select({
          id: rideshareRequests.id,
          passengerId: rideshareRequests.passengerId,
          passengerName: passengerProfile.name,
          passengerPhoto: passengerProfile.profilePhotoPath,
          pickupCity: rideshareRequests.pickupCity,
          pickupState: rideshareRequests.pickupState,
          preferredDate: rideshareRequests.preferredDate,
          flexibleDates: rideshareRequests.flexibleDates,
          passengersCount: rideshareRequests.passengersCount,
          cargoNeeds: rideshareRequests.cargoNeeds,
          notes: rideshareRequests.notes,
        })
        .from(rideshareRequests)
        .leftJoin(passengerProfile, eq(rideshareRequests.passengerId, passengerProfile.id))
        .where(
          and(
            eq(rideshareRequests.year, year),
            eq(rideshareRequests.isActive, true),
            eq(rideshareRequests.orgId, orgId),
          ),
        )
        .orderBy(asc(rideshareRequests.preferredDate)),
    ]);

    const offers = offersRows.map((o) => ({
      id: o.id,
      driverId: o.driverId,
      driverName: o.driverName ?? "Unknown",
      driverPhoto: o.driverPhoto ?? null,
      departureCity: o.departureCity,
      departureState: o.departureState,
      departureDate: o.departureDate,
      departureTime: o.departureTime,
      destination: o.destination,
      seatsAvailable: o.seatsAvailable,
      seatsTotal: o.seatsTotal,
      cargoSpace: o.cargoSpace,
      vehicleDescription: o.vehicleDescription,
      hasVehiclePass: o.hasVehiclePass,
      notes: o.notes,
      isOwner: o.driverId === user.id,
    }));

    const requests = requestsRows.map((r) => ({
      id: r.id,
      passengerId: r.passengerId,
      passengerName: r.passengerName ?? "Unknown",
      passengerPhoto: r.passengerPhoto ?? null,
      pickupCity: r.pickupCity,
      pickupState: r.pickupState,
      preferredDate: r.preferredDate,
      flexibleDates: r.flexibleDates,
      passengersCount: r.passengersCount,
      cargoNeeds: r.cargoNeeds,
      notes: r.notes,
      isOwner: r.passengerId === user.id,
    }));

    return apiSuccess({ offers, requests, year });
  } catch (error) {
    logError(error, { action: "member/rideshare" });
    return apiError("Failed to fetch rideshare data", 500);
  }
}
