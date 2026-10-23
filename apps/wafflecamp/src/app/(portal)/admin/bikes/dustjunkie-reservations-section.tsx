import { Bike } from "lucide-react";

import type { DustjunkieReservation } from "@/lib/dustjunkie/reservations";

interface DustjunkieReservationsSectionProps {
  reservations: DustjunkieReservation[];
  loadError?: boolean;
}

const POSITIVE = /^(paid|succeeded|signed|complete|completed|received|active)$/i;
const NEGATIVE = /^(pending|not\s*signed|unpaid|failed|overdue|missing)$/i;

/** Map a free-text status to a daisyUI badge tone. */
function statusBadgeClass(status: string | null): string {
  if (!status) return "badge-ghost";
  if (POSITIVE.test(status.trim())) return "badge-success";
  if (NEGATIVE.test(status.trim())) return "badge-warning";
  return "badge-ghost";
}

function StatusBadge({ status }: { status: string | null }) {
  if (!status) return <span className="text-base-content/40">—</span>;
  return <span className={`badge badge-sm ${statusBadgeClass(status)}`}>{status}</span>;
}

const formatType = (type: string | null): string => {
  if (!type) return "—";
  return type.replace(/_/g, " ");
};

export function DustjunkieReservationsSection({ reservations, loadError = false }: DustjunkieReservationsSectionProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <div className="flex items-center gap-2">
          <Bike className="h-5 w-5 text-primary" />
          <h2 className="font-semibold text-lg">DustJunkie Reservations</h2>
          <span className="badge badge-neutral badge-sm ml-1">{reservations.length}</span>
        </div>
        <p className="text-base-content/60 text-sm">Live bike rentals booked through PlayaCycle Ops (DustJunkie).</p>
      </div>

      <div className="card-body">
        {loadError ? (
          <div role="alert" className="alert alert-warning text-sm">
            Couldn't reach DustJunkie. The reservation list may be unavailable — try refreshing.
          </div>
        ) : reservations.length === 0 ? (
          <p className="text-base-content/60 text-sm">No reservations found for this camp yet.</p>
        ) : (
          <>
            {/* Mobile: stacked cards (no horizontal scroll). */}
            <ul className="space-y-3 sm:hidden">
              {reservations.map((r) => (
                <li key={r.id} className="rounded-lg border border-base-300 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.name}</div>
                      {r.email && <div className="truncate text-base-content/50 text-xs">{r.email}</div>}
                    </div>
                    <span className="badge badge-sm shrink-0 capitalize">{formatType(r.reservationType)}</span>
                  </div>
                  {r.bikeSummary && <p className="mt-1 text-base-content/60 text-sm">{r.bikeSummary}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium">
                      {r.paymentAmount != null ? `$${r.paymentAmount.toFixed(2)}` : "—"}
                    </span>
                    <StatusBadge status={r.paymentStatus} />
                    <StatusBadge status={r.waiverStatus} />
                  </div>
                </li>
              ))}
            </ul>

            {/* sm+: full table. */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Renter</th>
                    <th className="hidden md:table-cell">Bike</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Payment</th>
                    <th>Waiver</th>
                    <th className="hidden lg:table-cell">Deposit</th>
                  </tr>
                </thead>
                <tbody>
                  {reservations.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="font-medium">{r.name}</div>
                        {r.email && <div className="text-base-content/50 text-xs">{r.email}</div>}
                      </td>
                      <td className="hidden max-w-xs text-sm md:table-cell">{r.bikeSummary ?? "—"}</td>
                      <td className="whitespace-nowrap text-sm capitalize">{formatType(r.reservationType)}</td>
                      <td className="whitespace-nowrap">
                        {r.paymentAmount != null ? `$${r.paymentAmount.toFixed(2)}` : "—"}
                      </td>
                      <td>
                        <StatusBadge status={r.paymentStatus} />
                      </td>
                      <td>
                        <StatusBadge status={r.waiverStatus} />
                      </td>
                      <td className="hidden lg:table-cell">
                        <StatusBadge status={r.depositStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
