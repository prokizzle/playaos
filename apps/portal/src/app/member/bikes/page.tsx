import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { loadBikeWaiverStatus } from "@playa-os/portal-data/bikes/waiver-scope";
import { bikeRentalScopeCondition } from "@playa-os/portal-data/members/bike-rental-scope";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, notInArray } from "drizzle-orm";
import { AlertTriangle, Bike, CheckCircle, Clock } from "lucide-react";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { reserveBike } from "./actions";
import { BikeTypeCard } from "./bike-type-card";

function BikesHeader() {
  return (
    <div>
      <h1 className="font-bold text-2xl">Bike Rentals</h1>
      <p className="text-base-content/60">Rent a bike for getting around Black Rock City</p>
    </div>
  );
}

export default async function MemberBikesPage() {
  const { profileId, orgId, role } = await requireOrgContext();
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  // The guard checks the scope the page reads, so the year's single event's policy applies too.
  await requireEventFeatureInScope("BikeRentals", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <BikesHeader />
        <MemberScopeUnavailable scope={scope} action="/member/bikes" />
      </div>
    );
  }
  const scopeToken = eventScopeToken(scope);
  const reserve = reserveBike.bind(null, scopeToken);

  // Get bike types (org-level catalogue, no event column)
  const bikeTypesData = await dbAdmin.query.bikeTypes.findMany({
    where: and(eq(bikeTypes.isActive, true), eq(bikeTypes.orgId, orgId)),
    orderBy: (t, { asc }) => [asc(t.name)],
  });

  // Get the member's current rental in this scope (if any) using dbAdmin.select to avoid TypeScript recursion
  const rentalRows = await dbAdmin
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
    .leftJoin(bikeTypes, and(eq(bikeRentals.typeId, bikeTypes.id), eq(bikeTypes.orgId, orgId)))
    .leftJoin(bikeInventory, and(eq(bikeRentals.bikeId, bikeInventory.id), eq(bikeInventory.orgId, orgId)))
    .where(
      and(
        eq(bikeRentals.memberId, profileId),
        bikeRentalScopeCondition(orgId, scope),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
        eq(bikeRentals.orgId, orgId),
      ),
    )
    .limit(1);

  const rentalRow = rentalRows[0] ?? null;
  const currentRental = rentalRow
    ? {
        ...rentalRow,
        bike_type: rentalRow.bikeTypeName
          ? { name: rentalRow.bikeTypeName, description: rentalRow.bikeTypeDescription }
          : null,
        bike: rentalRow.inventoryBikeId ? { bikeId: rentalRow.inventoryBikeId } : null,
      }
    : null;

  // Check if the member signed this scope's bike waiver
  const { signed: hasSignedWaiver } = await loadBikeWaiverStatus(orgId, profileId, scope);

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

  // Keyed by scope: switching events remounts every form, so no draft from one event survives into another.
  return (
    <div key={scopeToken} className="space-y-6">
      <BikesHeader />

      {/* Current Rental Status */}
      {currentRental && (
        <Card
          title="Your Rental"
          actions={
            <span className={`badge ${statusColors[currentRental.status] || ""}`}>
              {statusLabels[currentRental.status] || currentRental.status}
            </span>
          }
        >
          <p className="text-base-content/60">{currentRental.bike_type?.name ?? "Bike"}</p>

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
                  <Button asChild variant="primary" className="btn-block">
                    <a
                      href={`${process.env.NEXT_PUBLIC_GIVEBUTTER_BIKE_URL}?amount=${currentRental.depositAmount}&custom_rental_id=${currentRental.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Pay ${Number(currentRental.depositAmount ?? 0).toFixed(2)} Deposit
                    </a>
                  </Button>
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
        </Card>
      )}

      {/* Waiver Warning */}
      {!hasSignedWaiver && !currentRental && (
        <div className="card border border-warning bg-warning/10 shadow-sm">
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
          <div key={scopeToken} className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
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
                hasSignedWaiver={hasSignedWaiver}
                reserve={reserve}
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
      <Card title="How Bike Rentals Work">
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
      </Card>
    </div>
  );
}
