import { and, eq, notInArray } from "drizzle-orm";
import { AlertTriangle, Bike, CheckCircle, Clock } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { bikeInventory, bikeRentals, bikeTypes, documentSignatures, documents } from "@/lib/drizzle/schema/schema";

import { BikeTypeCard } from "./bike-type-card";

export default async function MemberBikesPage() {
  const { profileId, orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Get bike types
  const bikeTypesData = await db.query.bikeTypes.findMany({
    where: and(eq(bikeTypes.isActive, true), eq(bikeTypes.orgId, orgId)),
    orderBy: (t, { asc }) => [asc(t.name)],
  });

  // Get user's current rental (if any) with related data using db.select to avoid TypeScript recursion
  const rentalRows = await db
    .select({
      id: bikeRentals.id,
      memberId: bikeRentals.memberId,
      status: bikeRentals.status,
      depositAmount: bikeRentals.depositAmount,
      bikeTypeName: bikeTypes.name,
      bikeTypeDescription: bikeTypes.description,
      inventoryBikeId: bikeInventory.bikeId,
    })
    .from(bikeRentals)
    .leftJoin(bikeTypes, eq(bikeRentals.typeId, bikeTypes.id))
    .leftJoin(bikeInventory, eq(bikeRentals.bikeId, bikeInventory.id))
    .where(
      and(
        eq(bikeRentals.memberId, profileId),
        eq(bikeRentals.year, year),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
        eq(bikeRentals.orgId, orgId),
      ),
    )
    .limit(1);

  const rentalRow = rentalRows[0] ?? null;
  const currentRental = rentalRow
    ? {
        ...rentalRow,
        bike_type: rentalRow.bikeTypeName ? { name: rentalRow.bikeTypeName, description: rentalRow.bikeTypeDescription } : null,
        bike: rentalRow.inventoryBikeId ? { bikeId: rentalRow.inventoryBikeId } : null,
      }
    : null;

  // Check if user has signed bike waiver
  const waiverDoc = await db.query.documents.findFirst({
    where: and(
      eq(documents.documentType, "bike_waiver"),
      eq(documents.isActive, true),
      eq(documents.orgId, orgId),
    ),
    columns: { id: true },
  });

  let hasSignedWaiver = false;
  if (waiverDoc) {
    const signedWaiver = await db.query.documentSignatures.findFirst({
      where: and(
        eq(documentSignatures.documentId, waiverDoc.id),
        eq(documentSignatures.userId, profileId),
        eq(documentSignatures.orgId, orgId),
      ),
      columns: { id: true },
    });
    hasSignedWaiver = !!signedWaiver;
  }

  const statusColors: Record<string, string> = {
    pending_waiver: "badge-warning",
    pending_payment: "badge-info",
    reserved: "badge-primary",
    checked_out: "badge-success",
  };

  const statusLabels: Record<string, string> = {
    pending_waiver: "Pending Waiver",
    pending_payment: "Pending Payment",
    reserved: "Reserved",
    checked_out: "Checked Out",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Bike Rentals</h1>
        <p className="text-base-content/60">Rent a bike for getting around Black Rock City</p>
      </div>

      {/* Current Rental Status */}
      {currentRental && (
        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="card-title">Your Rental</h2>
                <p className="text-base-content/60">{currentRental.bike_type?.name ?? "Bike"}</p>
              </div>
              <span className={`badge ${statusColors[currentRental.status] || ""}`}>
                {statusLabels[currentRental.status] || currentRental.status}
              </span>
            </div>

            <div className="mt-4 space-y-2">
              {currentRental.status === "pending_waiver" && (
                <div className="flex items-center gap-2 text-warning">
                  <AlertTriangle className="h-5 w-5" />
                  <span>Please sign the bike liability waiver to continue</span>
                </div>
              )}

              {currentRental.status === "pending_payment" && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-info">
                    <Clock className="h-5 w-5" />
                    <span>Complete payment to reserve your bike</span>
                  </div>
                  {process.env.NEXT_PUBLIC_GIVEBUTTER_BIKE_URL && (
                    <a
                      href={`${process.env.NEXT_PUBLIC_GIVEBUTTER_BIKE_URL}?amount=${currentRental.depositAmount}&custom_rental_id=${currentRental.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary btn-block"
                    >
                      Pay ${Number(currentRental.depositAmount ?? 0).toFixed(2)} Deposit
                    </a>
                  )}
                </div>
              )}

              {currentRental.status === "reserved" && (
                <div className="flex items-center gap-2 text-primary">
                  <CheckCircle className="h-5 w-5" />
                  <span>Your bike is reserved! Pick up at the bike station on playa.</span>
                </div>
              )}

              {currentRental.status === "checked_out" && currentRental.bike && (
                <div className="flex items-center gap-2 text-success">
                  <Bike className="h-5 w-5" />
                  <span>
                    Bike <strong>{currentRental.bike.bikeId}</strong> checked out to you
                  </span>
                </div>
              )}

              {currentRental.depositAmount && (
                <p className="text-base-content/60 text-sm">
                  Deposit: ${Number(currentRental.depositAmount).toFixed(2)} (refundable upon return)
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Waiver Warning */}
      {!hasSignedWaiver && !currentRental && (
        <div className="card border-warning bg-warning/10">
          <div className="card-body">
            <div className="flex items-start gap-4">
              <AlertTriangle className="mt-1 h-6 w-6 text-warning" />
              <div>
                <h3 className="font-semibold">Waiver Required</h3>
                <p className="text-base-content/60 text-sm">
                  You must sign the bike liability waiver before renting. Check the Documents section to sign required
                  waivers.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bike Types */}
      {!currentRental && (
        <div>
          <h2 className="mb-4 font-semibold text-lg">Available Bike Types</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {bikeTypesData.map((type) => (
              <BikeTypeCard
                key={type.id}
                bikeType={{
                  id: type.id,
                  name: type.name,
                  description: type.description,
                  daily_rate: Number(type.dailyRate),
                  deposit_amount: Number(type.depositAmount),
                }}
                userId={profileId}
                hasSignedWaiver={hasSignedWaiver}
              />
            ))}
          </div>

          {bikeTypesData.length === 0 && (
            <div className="rounded-lg border py-12 text-center text-base-content/60">
              <Bike className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p>No bike types available at this time.</p>
            </div>
          )}
        </div>
      )}

      {/* Info */}
      <div className="card bg-base-200">
        <div className="card-body">
          <h3 className="font-semibold">How Bike Rentals Work</h3>
          <ol className="list-inside list-decimal space-y-2 text-base-content/60 text-sm">
            <li>Sign the bike liability waiver (required)</li>
            <li>Select your bike type and pay the refundable deposit</li>
            <li>Pick up your bike at the camp bike station on playa</li>
            <li>Return your bike before departure to get your deposit back</li>
          </ol>
          <p className="mt-4 text-base-content/60 text-sm">
            <strong>Note:</strong> Deposits are refundable if the bike is returned in good condition. Damage or loss may
            result in deposit forfeiture.
          </p>
        </div>
      </div>
    </div>
  );
}
