import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Car, Users } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { caravans, caravanVehicles, profiles, rideshareOffers } from "@/lib/drizzle/schema/schema";

import { CaravanCard } from "./caravan-card";
import { CreateCaravanDialog } from "./create-caravan-dialog";

export default async function AdminCaravansPage() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const driverProfiles = alias(profiles, "driver_profiles");
  const creatorProfiles = alias(profiles, "creator_profiles");

  // Fetch caravans with creator profile
  const caravansRaw = await db
    .select({
      id: caravans.id,
      name: caravans.name,
      year: caravans.year,
      departureDate: caravans.departureDate,
      departureTime: caravans.departureTime,
      meetingPoint: caravans.meetingPoint,
      notes: caravans.notes,
      isActive: caravans.isActive,
      orgId: caravans.orgId,
      createdByName: creatorProfiles.name,
    })
    .from(caravans)
    .leftJoin(creatorProfiles, eq(caravans.createdBy, creatorProfiles.id))
    .where(and(eq(caravans.orgId, orgId), eq(caravans.year, year), eq(caravans.isActive, true)))
    .orderBy(asc(caravans.departureDate));

  // Fetch all vehicles for these caravans
  const caravanIds = caravansRaw.map((c) => c.id);
  const vehiclesRaw =
    caravanIds.length > 0
      ? await db
          .select({
            vehicleId: caravanVehicles.id,
            caravanId: caravanVehicles.caravanId,
            position: caravanVehicles.position,
            offerId: rideshareOffers.id,
            departureCity: rideshareOffers.departureCity,
            departureState: rideshareOffers.departureState,
            seatsTotal: rideshareOffers.seatsTotal,
            vehicleDescription: rideshareOffers.vehicleDescription,
            driverName: driverProfiles.name,
          })
          .from(caravanVehicles)
          .leftJoin(rideshareOffers, eq(caravanVehicles.rideshareOfferId, rideshareOffers.id))
          .leftJoin(driverProfiles, eq(rideshareOffers.driverId, driverProfiles.id))
          .where(eq(caravanVehicles.orgId, orgId))
      : [];

  const caravansData = caravansRaw.map((c) => ({
    ...c,
    createdByProfile: c.createdByName ? { name: c.createdByName } : null,
    caravanVehicles: vehiclesRaw
      .filter((v) => v.caravanId === c.id)
      .map((v) => ({
        id: v.vehicleId,
        position: v.position,
        rideshareOffer: v.offerId
          ? {
              id: v.offerId,
              departureCity: v.departureCity ?? "",
              departureState: v.departureState,
              seatsTotal: v.seatsTotal ?? 0,
              vehicleDescription: v.vehicleDescription,
              driver: v.driverName ? { name: v.driverName } : null,
            }
          : null,
      })),
  }));

  // Fetch available ride offers not in any caravan
  const availableOffersRaw = await db
    .select({
      id: rideshareOffers.id,
      departureCity: rideshareOffers.departureCity,
      departureState: rideshareOffers.departureState,
      departureDate: rideshareOffers.departureDate,
      departureTime: rideshareOffers.departureTime,
      seatsTotal: rideshareOffers.seatsTotal,
      vehicleDescription: rideshareOffers.vehicleDescription,
      driverName: driverProfiles.name,
    })
    .from(rideshareOffers)
    .leftJoin(driverProfiles, eq(rideshareOffers.driverId, driverProfiles.id))
    .where(and(eq(rideshareOffers.orgId, orgId), eq(rideshareOffers.year, year), eq(rideshareOffers.isActive, true)))
    .orderBy(asc(rideshareOffers.departureDate));

  const availableOffers = availableOffersRaw.map((o) => ({
    ...o,
    driver: o.driverName ? { name: o.driverName } : null,
  }));

  // Get IDs of offers already in caravans
  const assignedVehiclesData = await db
    .select({ rideshareOfferId: caravanVehicles.rideshareOfferId })
    .from(caravanVehicles)
    .where(eq(caravanVehicles.orgId, orgId));

  const assignedOfferIds = new Set(assignedVehiclesData.map((v) => v.rideshareOfferId));
  const unassignedOffers = availableOffers.filter((o) => !assignedOfferIds.has(o.id));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-3xl">Caravan Management</h1>
          <p className="text-base-content/60">Organize vehicles into coordinated arrival groups</p>
        </div>
        <CreateCaravanDialog />
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Car className="h-5 w-5" />
              <h3 className="font-semibold">Active Caravans</h3>
            </div>
            <p className="font-bold text-3xl">{caravansData.length}</p>
          </div>
        </div>

        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Users className="h-5 w-5" />
              <h3 className="font-semibold">Vehicles in Caravans</h3>
            </div>
            <p className="font-bold text-3xl">
              {caravansData.reduce((sum, c) => sum + (c.caravanVehicles?.length ?? 0), 0)}
            </p>
          </div>
        </div>

        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Car className="h-5 w-5" />
              <h3 className="font-semibold">Unassigned Vehicles</h3>
            </div>
            <p className="font-bold text-3xl">{unassignedOffers.length}</p>
          </div>
        </div>
      </div>

      {/* Caravans List */}
      <div>
        <h2 className="mb-4 font-semibold text-lg">Active Caravans</h2>
        {caravansData.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {caravansData.map((caravan) => (
              <CaravanCard key={caravan.id} caravan={caravan} unassignedOffers={unassignedOffers} />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border py-12 text-center text-base-content/60">
            <Car className="mx-auto mb-4 h-12 w-12 opacity-50" />
            <p>No caravans created yet.</p>
            <p className="text-sm">Create a caravan to start organizing vehicles.</p>
          </div>
        )}
      </div>

      {/* Unassigned Vehicles */}
      {unassignedOffers.length > 0 && (
        <div>
          <h2 className="mb-4 font-semibold text-lg">Unassigned Vehicles</h2>
          <div className="card border bg-base-100">
            <div className="card-body">
              <div className="overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th>From</th>
                      <th>Date</th>
                      <th>Vehicle</th>
                      <th>Seats</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unassignedOffers.map((offer) => (
                      <tr key={offer.id}>
                        <td>{offer.driver?.name ?? "Unknown"}</td>
                        <td>
                          {offer.departureCity}
                          {offer.departureState && `, ${offer.departureState}`}
                        </td>
                        <td>
                          {new Date(offer.departureDate).toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                        </td>
                        <td className="max-w-[150px] truncate">{offer.vehicleDescription ?? "—"}</td>
                        <td>{offer.seatsTotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
