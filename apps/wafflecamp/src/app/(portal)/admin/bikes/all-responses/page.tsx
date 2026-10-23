import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { type BikeInterestRow, listBikeInterestForYear } from "@/lib/queries/bike-interest";
import { createServiceClient } from "@/lib/supabase/server";

export default async function AdminBikeInterestAllResponsesPage() {
  // Admin gating is handled by `(portal)/admin/layout.tsx`.
  let year = new Date().getFullYear();
  let rows: BikeInterestRow[] = [];
  let loadError = false;
  try {
    if (globalBackend() === "playaos") {
      const domains = await requirePlayaosAdmin();
      year = await domains.importantDates.getActiveYear();
      rows = await domains.bikes.listInterest(year);
    } else rows = await listBikeInterestForYear(createServiceClient(), year);
  } catch (error) {
    loadError = true;
    logError(error, { action: "AdminBikeInterestAllResponsesPage.bikeInterest" });
  }

  const labelFor = (r: BikeInterestRow): string => {
    if (r.wants_bike_rental === true) return r.bike_type_preference ?? "yes";
    if (r.wants_bike_rental === false) return "no";
    return "—";
  };

  const sorted = [...rows].sort((a, b) => (a.profiles?.name ?? "").localeCompare(b.profiles?.name ?? ""));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Bike Interest — All Responses (${year})`}
        subtitle={`${rows.length} total RSVPs`}
        actions={
          <Link className="btn btn-sm btn-ghost" href="/admin/bikes">
            ← Back to fleet
          </Link>
        }
      />
      {loadError && (
        <div role="alert" className="alert alert-warning text-sm">
          Couldn't load bike interest data. Try refreshing.
        </div>
      )}
      {/* TODO: migrate to <DataTable> when we outgrow client-side rendering at ~500+ RSVPs */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th className="hidden sm:table-cell">Email</th>
                  <th>Answer</th>
                  <th className="hidden md:table-cell">Arrives</th>
                  <th className="hidden md:table-cell">Attendance</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.user_id}>
                    <td>{r.profiles?.name ?? "—"}</td>
                    <td className="hidden sm:table-cell">{r.profiles?.email ?? "—"}</td>
                    <td>{labelFor(r)}</td>
                    <td className="hidden md:table-cell">{r.arrival_date ?? "—"}</td>
                    <td className="hidden md:table-cell">{r.attendance_response ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
