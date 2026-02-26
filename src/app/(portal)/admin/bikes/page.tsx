import { Bike, CheckCircle, Package, Users } from "lucide-react";

import { createServiceClient } from "@/lib/supabase/server";

import { BikeInventoryTable } from "./bike-inventory-table";
import { RentalQueue } from "./rental-queue";

export default async function AdminBikesPage() {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  // Fetch all bike inventory
  const { data: inventory } = await supabase
    .from("bike_inventory")
    .select(`
      *,
      bike_type:bike_types(name),
      current_renter:profiles!bike_inventory_current_renter_id_fkey(name)
    `)
    .order("bike_id");

  // Fetch all active rentals for this year
  const { data: rentals } = await supabase
    .from("bike_rentals")
    .select(`
      *,
      member:profiles!bike_rentals_member_id_fkey(name, email),
      bike_type:bike_types(name),
      bike:bike_inventory(bike_id)
    `)
    .eq("year", year)
    .not("status", "in", '("returned","cancelled")')
    .order("created_at", { ascending: false });

  // Calculate stats
  const totalBikes = inventory?.length ?? 0;
  const availableBikes = inventory?.filter((b) => b.status === "available").length ?? 0;
  const rentedBikes = inventory?.filter((b) => b.status === "rented").length ?? 0;
  const pendingCheckouts = rentals?.filter((r) => r.status === "reserved").length ?? 0;

  const _statusColors: Record<string, string> = {
    available: "badge-success",
    rented: "badge-warning",
    maintenance: "badge-error",
    retired: "badge-neutral",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Bike Fleet Management</h1>
        <p className="text-base-content/60">Manage bike inventory, check-outs, and returns</p>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Package className="h-5 w-5" />
              <h3 className="font-semibold">Total Fleet</h3>
            </div>
            <p className="font-bold text-3xl">{totalBikes}</p>
          </div>
        </div>

        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-success">
              <Bike className="h-5 w-5" />
              <h3 className="font-semibold">Available</h3>
            </div>
            <p className="font-bold text-3xl">{availableBikes}</p>
          </div>
        </div>

        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-warning">
              <Users className="h-5 w-5" />
              <h3 className="font-semibold">Rented Out</h3>
            </div>
            <p className="font-bold text-3xl">{rentedBikes}</p>
          </div>
        </div>

        <div className="card border bg-base-100">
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
      {rentals && rentals.filter((r) => r.status === "reserved").length > 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b p-6">
            <h2 className="font-semibold text-lg">Pending Check-outs</h2>
          </div>
          <div className="p-6">
            <RentalQueue rentals={rentals.filter((r) => r.status === "reserved")} inventory={inventory ?? []} />
          </div>
        </div>
      )}

      {/* Bike Inventory Table */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-lg">Bike Inventory</h2>
        </div>
        <BikeInventoryTable inventory={inventory ?? []} />
      </div>

      {/* Currently Rented */}
      {rentals && rentals.filter((r) => r.status === "checked_out").length > 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="border-base-300 border-b p-6">
            <h2 className="font-semibold text-lg">Currently Rented</h2>
          </div>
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
                      <td className="font-bold font-mono">{rental.bike?.bike_id ?? "—"}</td>
                      <td>{rental.bike_type?.name}</td>
                      <td>{rental.member?.name}</td>
                      <td>{rental.checked_out_at ? new Date(rental.checked_out_at).toLocaleDateString() : "—"}</td>
                      <td>${rental.deposit_amount?.toFixed(2) ?? "0.00"}</td>
                      <td>
                        <button type="button" className="btn btn-sm btn-outline">
                          Return
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
