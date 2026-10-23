import { redirect } from "next/navigation";

import { Bike, CheckCircle, Package, Users } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import {
  type DustjunkieReservation,
  findInterestedNotReserved,
  getCampReservations,
} from "@/lib/dustjunkie/reservations";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import { type BikeInterestRow, listBikeInterestForYear } from "@/lib/queries/bike-interest";
import { createServiceClient } from "@/lib/supabase/server";

import {
  addBikeToInventory,
  checkoutBike,
  markBikeRentalPaid,
  nudgeUnansweredBikeInterest,
  sendBikeBookingLink,
} from "./actions";
import { AddBikeForm, type AddBikeFormActions } from "./add-bike-form";
import { BikeInterestSection, type BikeInterestSectionActions } from "./bike-interest-section";
import { BikeInventoryTable } from "./bike-inventory-table";
import { DustjunkieReservationsSection } from "./dustjunkie-reservations-section";
import { InterestedNotReservedSection } from "./interested-not-reserved-section";
import { RentalQueue, type RentalQueueActions } from "./rental-queue";
import type { SendBookingLinkActions } from "./send-booking-link-button";

export default async function AdminBikesPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Kick off the external DustJunkie fetch up front so it overlaps the Supabase
  // queries below instead of adding its latency to the critical render path.
  // Resolves to a tagged result so a vendor outage never rejects the render.
  const dustjunkiePromise = getCampReservations().then(
    (reservations) => ({ reservations, error: false }),
    (err) => {
      logError(err, { action: "AdminBikesPage.getCampReservations" });
      return { reservations: [] as DustjunkieReservation[], error: true };
    },
  );
  const domains = globalBackend() === "playaos" ? await requirePlayaosAdmin() : getPlayaos(memberToken);
  const year = globalBackend() === "playaos" ? await domains.importantDates.getActiveYear() : new Date().getFullYear();
  const { inventory, bikeTypes, rentals } = await domains.bikes.getAdminPageData(year);

  // Calculate stats
  const totalBikes = inventory?.length ?? 0;
  const availableBikes = inventory?.filter((b) => b.status === "available").length ?? 0;
  const rentedBikes = inventory?.filter((b) => b.status === "rented").length ?? 0;
  const rentalRequests =
    rentals?.filter((r) => ["pending_waiver", "pending_payment", "reserved"].includes(r.status)) ?? [];
  const pendingCheckouts = rentalRequests.filter((r) => r.status === "reserved").length;

  // Degrade gracefully: the bike-interest section is non-critical, so if the
  // query fails we render with 0 RSVPs instead of crashing the whole page.
  let interestRows: BikeInterestRow[] = [];
  let bikeInterestLoadError = false;
  try {
    interestRows =
      globalBackend() === "playaos"
        ? await domains.bikes.listInterest(year)
        : await listBikeInterestForYear(createServiceClient(), year);
  } catch (err) {
    bikeInterestLoadError = true;
    logError(err, { action: "AdminBikesPage.listBikeInterest", extra: { year } });
  }

  const { reservations: dustjunkieReservations, error: dustjunkieLoadError } = await dustjunkiePromise;

  // Members who want a bike but have no DustJunkie reservation (matched by email).
  // Skip when EITHER source failed: a missing reservations list would flag
  // everyone as "not reserved", and a missing interest list would falsely show
  // an all-clear. The section then renders a "couldn't load" warning instead.
  const interestDataUnavailable = dustjunkieLoadError || bikeInterestLoadError;
  const interestedNotReserved = interestDataUnavailable
    ? []
    : findInterestedNotReserved(interestRows, dustjunkieReservations);

  return (
    <div className="space-y-6">
      <PageHeader title="Bike Fleet Management" subtitle="Manage bike inventory, check-outs, and returns" />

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
              <h3 className="font-semibold">Ready for Checkout</h3>
            </div>
            <p className="font-bold text-3xl">{pendingCheckouts}</p>
          </div>
        </div>
      </div>

      <BikeInterestSection
        year={year}
        rows={interestRows}
        loadError={bikeInterestLoadError}
        actions={{ nudgeUnansweredBikeInterest } satisfies BikeInterestSectionActions}
      />

      <DustjunkieReservationsSection reservations={dustjunkieReservations} loadError={dustjunkieLoadError} />

      <InterestedNotReservedSection
        members={interestedNotReserved}
        actions={{ sendBikeBookingLink } satisfies SendBookingLinkActions}
        dataUnavailable={interestDataUnavailable}
      />

      {/* Add Bike */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-lg">Add Bike to Fleet</h2>
        </div>
        <div className="card-body">
          <AddBikeForm bikeTypes={bikeTypes ?? []} actions={{ addBikeToInventory } satisfies AddBikeFormActions} />
        </div>
      </div>

      {/* Rental Requests */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-lg">Rental Requests</h2>
        </div>
        <div className="card-body">
          {rentalRequests.length > 0 ? (
            <RentalQueue
              rentals={rentalRequests}
              inventory={inventory ?? []}
              actions={{ checkoutBike, markBikeRentalPaid } satisfies RentalQueueActions}
            />
          ) : (
            <p className="text-base-content/60 text-sm">No active rental requests.</p>
          )}
        </div>
      </div>

      {/* Bike Inventory Table */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-lg">Bike Inventory</h2>
        </div>
        <BikeInventoryTable inventory={inventory ?? []} />
      </div>

      {/* Currently Rented */}
      {rentals && rentals.filter((r) => r.status === "checked_out").length > 0 && (
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <h2 className="font-semibold text-lg">Currently Rented</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Bike ID</th>
                  <th className="hidden sm:table-cell">Type</th>
                  <th>Renter</th>
                  <th className="hidden sm:table-cell">Checked Out</th>
                  <th className="hidden md:table-cell">Deposit</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rentals
                  .filter((r) => r.status === "checked_out")
                  .map((rental) => (
                    <tr key={rental.id}>
                      <td className="font-bold font-mono">{rental.bike?.bike_id ?? "—"}</td>
                      <td className="hidden sm:table-cell">{rental.bike_type?.name}</td>
                      <td>{rental.member?.name}</td>
                      <td className="hidden sm:table-cell">
                        {rental.checked_out_at ? new Date(rental.checked_out_at).toLocaleDateString() : "—"}
                      </td>
                      <td className="hidden md:table-cell">${rental.deposit_amount?.toFixed(2) ?? "0.00"}</td>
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
