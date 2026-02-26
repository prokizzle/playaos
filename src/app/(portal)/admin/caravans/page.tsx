import { Car, Users } from "lucide-react";

import { createServiceClient } from "@/lib/supabase/server";

import { CaravanCard } from "./caravan-card";
import { CreateCaravanDialog } from "./create-caravan-dialog";

export default async function AdminCaravansPage() {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  // Fetch caravans with their vehicles
  const { data: caravans } = await supabase
    .from("caravans")
    .select(`
      *,
      created_by_profile:profiles!caravans_created_by_fkey(name),
      vehicles:caravan_vehicles(
        id,
        position,
        rideshare_offer:rideshare_offers(
          id,
          departure_city,
          departure_state,
          seats_total,
          vehicle_description,
          driver:profiles!rideshare_offers_driver_id_fkey(name)
        )
      )
    `)
    .eq("year", year)
    .eq("is_active", true)
    .order("departure_date");

  // Fetch available ride offers not in any caravan
  const { data: availableOffers } = await supabase
    .from("rideshare_offers")
    .select(`
      id,
      departure_city,
      departure_state,
      departure_date,
      departure_time,
      seats_total,
      vehicle_description,
      driver:profiles!rideshare_offers_driver_id_fkey(name)
    `)
    .eq("year", year)
    .eq("is_active", true)
    .order("departure_date");

  // Get IDs of offers already in caravans
  const { data: assignedVehicles } = await supabase.from("caravan_vehicles").select("rideshare_offer_id");

  const assignedOfferIds = new Set(assignedVehicles?.map((v) => v.rideshare_offer_id) ?? []);
  const unassignedOffers = availableOffers?.filter((o) => !assignedOfferIds.has(o.id)) ?? [];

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
            <p className="font-bold text-3xl">{caravans?.length ?? 0}</p>
          </div>
        </div>

        <div className="card border bg-base-100">
          <div className="card-body">
            <div className="flex items-center gap-2 text-primary">
              <Users className="h-5 w-5" />
              <h3 className="font-semibold">Vehicles in Caravans</h3>
            </div>
            <p className="font-bold text-3xl">
              {caravans?.reduce((sum, c) => sum + (c.vehicles?.length ?? 0), 0) ?? 0}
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
        {caravans && caravans.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {caravans.map((caravan) => (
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
                          {offer.departure_city}
                          {offer.departure_state && `, ${offer.departure_state}`}
                        </td>
                        <td>
                          {new Date(offer.departure_date).toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                        </td>
                        <td className="max-w-[150px] truncate">{offer.vehicle_description ?? "—"}</td>
                        <td>{offer.seats_total}</td>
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
