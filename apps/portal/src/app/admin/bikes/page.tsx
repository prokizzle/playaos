import { db } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, asc, eq, notInArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Bike, CheckCircle, Package, Users } from "lucide-react";

import { returnBike } from "./actions";
import { BikeInventoryTable } from "./bike-inventory-table";
import { RentalQueue } from "./rental-queue";
import { ReturnBikeButton } from "./return-bike-button";

export default async function AdminBikesPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-3xl">Bike Fleet Management</h1>
        <SectionCard>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable bike rentals.</p>
        </SectionCard>
      </div>
    );
  }
  const year = activeYear.year;

  // Fetch all bike inventory
  const inventory = await db.query.bikeInventory.findMany({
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
  const allBikeTypes = await db.query.bikeTypes.findMany({
    where: eq(bikeTypes.orgId, orgId),
    columns: { id: true, name: true },
  });
  const bikeTypeMap = new Map(allBikeTypes.map((t) => [t.id, t.name]));

  // Fetch all active rentals for this year (use select+join to avoid Drizzle relational type issues).
  // V1: scope JOIN to orgId so a cross-tenant memberId would not leak member name/email.
  const memberProfiles = alias(profiles, "member_profile");
  const rentals = await db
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
        eq(bikeRentals.year, year),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
      ),
    )
    .orderBy(asc(bikeRentals.createdAt));

  // Calculate stats
  const totalBikes = inventory.length;
  const availableBikes = inventory.filter((b) => b.status === "available").length;
  const rentedBikes = inventory.filter((b) => b.status === "rented").length;
  const pendingCheckouts = rentals.filter((r) => r.status === "reserved").length;

  // Pre-build id → bikeId map so the "Currently Rented" table is O(rentals)
  // instead of O(rentals × inventory) via inventory.find on every row.
  const inventoryIdToBikeId = new Map(inventory.map((b) => [b.id, b.bikeId]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Bike Fleet Management</h1>
        <p className="text-base-content/60">Manage bike inventory, check-outs, and returns</p>
      </div>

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
        <SectionCard title="Pending Check-outs">
          <RentalQueue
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
        </SectionCard>
      )}

      {/* Bike Inventory Table */}
      <SectionCard noPadding title="Bike Inventory">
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
      </SectionCard>

      {/* Currently Rented */}
      {rentals.filter((r) => r.status === "checked_out").length > 0 && (
        <SectionCard noPadding title="Currently Rented">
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
                        <ReturnBikeButton rentalId={rental.id} actions={{ returnBike }} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
