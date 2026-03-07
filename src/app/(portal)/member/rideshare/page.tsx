import Link from "next/link";

import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AlertTriangle, Car, Search, Users } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  memberCampYears,
  profiles,
  rideshareOffers,
  ridesharePassengers,
  rideshareRequests,
} from "@/lib/drizzle/schema/schema";

import { CreateOfferDialog } from "./create-offer-dialog";
import { CreateRequestDialog } from "./create-request-dialog";
import { RideOfferCard } from "./ride-offer-card";
import { RideRequestCard } from "./ride-request-card";

export default async function MemberRidesharePage() {
  const { profileId, orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Check if user has a ticket (ticket_status is now on member_camp_years)
  const campYearRow = await db.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.userId, profileId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
    columns: { ticketStatus: true },
  });

  const hasTicket = campYearRow?.ticketStatus === "have_ticket";

  const driverProfiles = alias(profiles, "driver_profile");
  const passengerProfiles = alias(profiles, "passenger_profile");

  // Get active ride offers for this year with driver info and passenger count
  const offersData = await db
    .select({
      id: rideshareOffers.id,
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
      driverId: rideshareOffers.driverId,
      driverName: driverProfiles.name,
    })
    .from(rideshareOffers)
    .leftJoin(driverProfiles, eq(rideshareOffers.driverId, driverProfiles.id))
    .where(and(eq(rideshareOffers.year, year), eq(rideshareOffers.isActive, true), eq(rideshareOffers.orgId, orgId)))
    .orderBy(asc(rideshareOffers.departureDate));

  const offerIds = offersData.map((o) => o.id);
  const passengerCounts =
    offerIds.length > 0
      ? await db
          .select({ offerId: ridesharePassengers.offerId, passengerCount: count() })
          .from(ridesharePassengers)
          .where(inArray(ridesharePassengers.offerId, offerIds))
          .groupBy(ridesharePassengers.offerId)
      : [];
  const passengerCountMap = new Map(passengerCounts.map((r) => [r.offerId, r.passengerCount]));

  const offers = offersData.map((o) => ({
    ...o,
    driver: o.driverName ? { name: o.driverName } : null,
    passengers: [{ count: passengerCountMap.get(o.id) ?? 0 }],
  }));

  // Get active ride requests for this year with passenger info
  const requestsData = await db
    .select({
      id: rideshareRequests.id,
      pickupCity: rideshareRequests.pickupCity,
      pickupState: rideshareRequests.pickupState,
      preferredDate: rideshareRequests.preferredDate,
      flexibleDates: rideshareRequests.flexibleDates,
      passengersCount: rideshareRequests.passengersCount,
      cargoNeeds: rideshareRequests.cargoNeeds,
      notes: rideshareRequests.notes,
      passengerId: rideshareRequests.passengerId,
      passengerName: passengerProfiles.name,
    })
    .from(rideshareRequests)
    .leftJoin(passengerProfiles, eq(rideshareRequests.passengerId, passengerProfiles.id))
    .where(
      and(
        eq(rideshareRequests.year, year),
        eq(rideshareRequests.isActive, true),
        isNull(rideshareRequests.matchedOfferId),
        eq(rideshareRequests.orgId, orgId),
      ),
    )
    .orderBy(asc(rideshareRequests.preferredDate));

  const requests = requestsData.map((r) => ({
    ...r,
    passenger: r.passengerName ? { name: r.passengerName } : null,
  }));

  // Get user's own active offers
  const myOffers = await db
    .select()
    .from(rideshareOffers)
    .where(
      and(
        eq(rideshareOffers.driverId, profileId),
        eq(rideshareOffers.year, year),
        eq(rideshareOffers.isActive, true),
        eq(rideshareOffers.orgId, orgId),
      ),
    );

  // Get user's own active requests
  const myRequests = await db
    .select()
    .from(rideshareRequests)
    .where(
      and(
        eq(rideshareRequests.passengerId, profileId),
        eq(rideshareRequests.year, year),
        eq(rideshareRequests.isActive, true),
        eq(rideshareRequests.orgId, orgId),
      ),
    );

  if (!hasTicket) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-bold text-2xl">Rideshare Board</h1>
          <p className="text-base-content/60">Find or offer rides to Black Rock City</p>
        </div>

        <div className="card border-warning bg-warning/10">
          <div className="card-body">
            <div className="flex items-start gap-4">
              <AlertTriangle className="mt-1 h-6 w-6 text-warning" />
              <div>
                <h3 className="font-semibold">Ticket Required</h3>
                <p className="text-base-content/60 text-sm">
                  You need to have a ticket to access the rideshare board. This helps ensure that everyone coordinating
                  rides is actually attending.
                </p>
                <Link href="/member/playa" className="btn btn-sm btn-outline mt-4">
                  Update Ticket Status
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-2xl">Rideshare Board</h1>
          <p className="text-base-content/60">Find or offer rides to Black Rock City</p>
        </div>
        <div className="flex gap-2">
          <CreateOfferDialog userId={profileId} />
          <CreateRequestDialog userId={profileId} />
        </div>
      </div>

      {/* My Active Listings */}
      {(myOffers.length > 0 || myRequests.length > 0) && (
        <div className="card border bg-base-100">
          <div className="card-body">
            <h2 className="card-title text-lg">Your Listings</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {myOffers.map((offer) => (
                <div key={offer.id} className="rounded-lg border border-success/30 bg-success/10 p-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Car className="h-4 w-4" />
                    <span className="font-medium">Offering ride</span>
                    <span className="badge badge-secondary">{offer.seatsAvailable} seats</span>
                  </div>
                  <p className="mt-1 text-base-content/60 text-sm">
                    {offer.departureCity} → {offer.destination}
                  </p>
                </div>
              ))}
              {myRequests.map((request) => (
                <div key={request.id} className="rounded-lg border border-info/30 bg-info/10 p-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Search className="h-4 w-4" />
                    <span className="font-medium">Looking for ride</span>
                  </div>
                  <p className="mt-1 text-base-content/60 text-sm">From {request.pickupCity}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Available Rides */}
      <div>
        <div className="mb-4 flex items-center gap-2">
          <Car className="h-5 w-5" />
          <h2 className="font-semibold text-lg">Available Rides</h2>
          <span className="badge badge-outline">{offers.length}</span>
        </div>

        {offers.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {offers.map((offer) => (
              <RideOfferCard key={offer.id} offer={offer} currentUserId={profileId} />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border py-12 text-center text-base-content/60">
            <Car className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No rides offered yet. Be the first to offer a ride!</p>
          </div>
        )}
      </div>

      {/* Ride Requests */}
      <div>
        <div className="mb-4 flex items-center gap-2">
          <Users className="h-5 w-5" />
          <h2 className="font-semibold text-lg">Looking for Rides</h2>
          <span className="badge badge-outline">{requests.length}</span>
        </div>

        {requests.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {requests.map((request) => (
              <RideRequestCard key={request.id} request={request} currentUserId={profileId} />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border py-12 text-center text-base-content/60">
            <Search className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No ride requests posted yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
