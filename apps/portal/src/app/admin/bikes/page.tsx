import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { listBikeInterestForEvent, listBikeInterestForYear } from "@playa-os/portal-data/dustjunkie/interest";
import { bikeRentalScopeCondition } from "@playa-os/portal-data/members/bike-rental-scope";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq, notInArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Bike, CheckCircle, Package, Users } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

import { checkoutBike, returnBike } from "./actions";
import { BikeInterestCard } from "./bike-interest-card";
import { BikeInventoryTable } from "./bike-inventory-table";
import { RentalQueue } from "./rental-queue";
import { ReturnBikeButton } from "./return-bike-button";

/** Active rentals of the scope (ADR-132). The member JOIN is org-scoped so a foreign memberId never leaks. */
function loadScopeRentals(orgId: string, scope: RenderableEventScope) {
  const memberProfiles = alias(profiles, "member_profile");
  return dbAdmin
    .select({
      id: bikeRentals.id,
      memberId: bikeRentals.memberId,
      bikeId: bikeRentals.bikeId,
      typeId: bikeRentals.typeId,
      status: bikeRentals.status,
      depositAmount: bikeRentals.depositAmount,
      checkedOutAt: bikeRentals.checkedOutAt,
      createdAt: bikeRentals.createdAt,
      memberName: memberProfiles.name,
      memberEmail: memberProfiles.email,
    })
    .from(bikeRentals)
    .leftJoin(memberProfiles, and(eq(bikeRentals.memberId, memberProfiles.id), eq(memberProfiles.orgId, orgId)))
    .where(
      and(
        eq(bikeRentals.orgId, orgId),
        bikeRentalScopeCondition(orgId, scope),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
      ),
    )
    .orderBy(asc(bikeRentals.createdAt));
}

/** Bike-interest answers of the scope: the event's participation details, or the annual member year. */
function loadScopeInterest(orgId: string, scope: RenderableEventScope) {
  return scope.kind === "event"
    ? listBikeInterestForEvent(orgId, scope.event.id, scope.year)
    : listBikeInterestForYear(orgId, scope.year);
}

interface BikesHeaderProps {
  scopeLabel?: string;
}

function BikesHeader({ scopeLabel }: BikesHeaderProps) {
  return (
    <div>
      <h1 className="font-bold text-3xl">Bike Fleet Management{scopeLabel ? ` ${scopeLabel}` : ""}</h1>
      <p className="text-base-content/60">Manage bike inventory, check-outs, and returns</p>
    </div>
  );
}

export default async function AdminBikesPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  // The guard checks the scope the page reads, so the year's single event's policy applies too.
  await requireEventFeatureInScope("BikeRentals", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <BikesHeader />
        <AdminScopeUnavailable scope={scope} action="/admin/bikes" feature="bike rentals" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const scopeToken = eventScopeToken(scope);

  // Fetch all bike inventory
  const inventory = await dbAdmin.query.bikeInventory.findMany({
    where: eq(bikeInventory.orgId, orgId),
    orderBy: [asc(bikeInventory.bikeId)],
    with: {
      bikeType: {
        columns: { name: true },
      },
      profile_currentRenterId: {
        columns: { name: true },
      },
    },
  });

  // Fetch bike types for name lookup
  const allBikeTypes = await dbAdmin.query.bikeTypes.findMany({
    where: eq(bikeTypes.orgId, orgId),
    columns: { id: true, name: true },
  });
  const bikeTypeMap = new Map(allBikeTypes.map((t) => [t.id, t.name]));

  // Rentals and interest follow the scope; inventory and bike types are org-wide stock.
  const [rentals, interest] = await Promise.all([loadScopeRentals(orgId, scope), loadScopeInterest(orgId, scope)]);
  const rentingMembers = new Set(rentals.map((r) => r.memberId));
  const interestedNotReserved = interest.filter(
    (row) => row.wantsBikeRental === true && !rentingMembers.has(row.userId),
  );

  // Calculate stats
  const totalBikes = inventory.length;
  const availableBikes = inventory.filter((b) => b.status === "available").length;
  const rentedBikes = inventory.filter((b) => b.status === "rented").length;
  const pendingCheckouts = rentals.filter((r) => r.status === "reserved").length;

  // Pre-build id → bikeId map so the "Currently Rented" table is O(rentals)
  // instead of O(rentals × inventory) via inventory.find on every row.
  const inventoryIdToBikeId = new Map(inventory.map((b) => [b.id, b.bikeId]));

  return (
    <div key={scopeToken} className="space-y-6">
      <BikesHeader scopeLabel={scopeLabel} />

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Package className="h-5 w-5" />
              <h3 className="font-semibold">Total Fleet</h3>
            </div>
            <p className="font-bold text-3xl">{totalBikes}</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-success">
              <Bike className="h-5 w-5" />
              <h3 className="font-semibold">Available</h3>
            </div>
            <p className="font-bold text-3xl">{availableBikes}</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-warning">
              <Users className="h-5 w-5" />
              <h3 className="font-semibold">Rented Out</h3>
            </div>
            <p className="font-bold text-3xl">{rentedBikes}</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex items-center gap-2 text-info">
              <CheckCircle className="h-5 w-5" />
              <h3 className="font-semibold">Pending Checkout</h3>
            </div>
            <p className="font-bold text-3xl">{pendingCheckouts}</p>
          </div>
        </div>
      </div>

      {/* Rental Queue - Pending Checkouts */}
      {rentals.filter((r) => r.status === "reserved").length > 0 && (
        <Card title={`Pending Check-outs (${scopeLabel})`}>
          <RentalQueue
            key={scopeToken}
            actions={{ checkoutBike: checkoutBike.bind(null, scopeToken) }}
            rentals={rentals
              .filter((r) => r.status === "reserved")
              .map((r) => ({
                id: r.id,
                member: r.memberName != null ? { name: r.memberName, email: r.memberEmail } : null,
                bikeType: r.typeId ? { name: bikeTypeMap.get(r.typeId) ?? "Unknown" } : null,
                depositAmount: r.depositAmount,
                createdAt: r.createdAt,
              }))}
            inventory={inventory.map((b) => ({
              id: b.id,
              bikeId: b.bikeId,
              status: b.status,
              bikeType: b.bikeType ?? null,
            }))}
          />
        </Card>
      )}

      <BikeInterestCard scopeLabel={scopeLabel} interested={interestedNotReserved} />

      {/* Bike Inventory Table */}
      <Card noPadding title="Bike Inventory">
        <BikeInventoryTable
          inventory={inventory.map((b) => ({
            id: b.id,
            bikeId: b.bikeId,
            status: b.status,
            notes: b.notes,
            bikeType: b.bikeType ?? null,
            currentRenter: b.profile_currentRenterId ?? null,
          }))}
        />
      </Card>

      {/* Currently Rented */}
      {rentals.filter((r) => r.status === "checked_out").length > 0 && (
        <Card noPadding title={`Currently Rented (${scopeLabel})`}>
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Bike ID</th>
                  <th>Type</th>
                  <th>Renter</th>
                  <th>Checked Out</th>
                  <th>Deposit</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rentals
                  .filter((r) => r.status === "checked_out")
                  .map((rental) => (
                    <tr key={rental.id}>
                      <td className="font-bold font-mono">
                        {rental.bikeId ? (inventoryIdToBikeId.get(rental.bikeId) ?? "—") : "—"}
                      </td>
                      <td>{rental.typeId ? bikeTypeMap.get(rental.typeId) : "—"}</td>
                      <td>{rental.memberName}</td>
                      <td>{rental.checkedOutAt ? new Date(rental.checkedOutAt).toLocaleDateString() : "—"}</td>
                      <td>${Number(rental.depositAmount ?? 0).toFixed(2)}</td>
                      <td>
                        <ReturnBikeButton
                          rentalId={rental.id}
                          actions={{ returnBike: returnBike.bind(null, scopeToken) }}
                        />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
