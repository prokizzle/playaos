import { Bike, CheckCircle, FileSignature, ShieldCheck, Wallet } from "lucide-react";

import type { DustjunkieReservation } from "@/lib/dustjunkie/reservations";
import { formatShortDate } from "@/lib/utils/date-format";

interface MyBikeReservationProps {
  reservations: DustjunkieReservation[];
  /** True when the DustJunkie reservation lookup failed. */
  loadError?: boolean;
}

// Map a free-text vendor status to a daisyUI badge tone. Negative/pending states
// are checked FIRST because they embed positive words (e.g. "Not Signed" contains
// "signed"); a positive word only wins when no negation is present.
const badgeTone = (status: string | null): string => {
  const s = status?.trim().toLowerCase() ?? "";
  if (/(\bnot\b|unsigned|unpaid|pending|owed|awaiting|declined|failed|cancel)/.test(s)) return "badge-warning";
  if (/(paid|signed|reserved|checked|refunded|complete|held)/.test(s)) return "badge-success";
  return "badge-neutral";
};

const StatusBadge = ({ icon: Icon, label, value }: { icon: typeof Bike; label: string; value: string | null }) =>
  value ? (
    <span className={`badge ${badgeTone(value)} gap-1`}>
      <Icon className="h-3 w-3" />
      {label}: {value}
    </span>
  ) : null;

export function MyBikeReservation({ reservations, loadError = false }: MyBikeReservationProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <div className="flex items-center gap-2">
          <Bike className="h-5 w-5 text-primary" />
          <h2 className="font-semibold text-lg">Your Bike Reservation</h2>
        </div>
      </div>

      <div className="card-body">
        {loadError ? (
          <div role="alert" className="alert alert-warning text-sm">
            Couldn't load your DustJunkie reservation — try refreshing.
          </div>
        ) : reservations.length === 0 ? (
          <div className="text-base-content/60 text-sm">
            <p>You don't have a bike reservation yet.</p>
            <p className="mt-1">
              Browse the options below and request a bike — your reservation will appear here once DustJunkie confirms
              it.
            </p>
          </div>
        ) : (
          <ul className="space-y-4">
            {reservations.map((r) => (
              <li key={r.id} className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{r.bikeSummary ?? r.reservationType ?? "Bike rental"}</span>
                  {r.paymentAmount != null && (
                    <span className="font-semibold text-sm">${r.paymentAmount.toFixed(2)}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge icon={Wallet} label="Payment" value={r.paymentStatus} />
                  <StatusBadge icon={CheckCircle} label="Rental" value={r.rentalStatus} />
                  <StatusBadge icon={FileSignature} label="Waiver" value={r.waiverStatus} />
                  <StatusBadge icon={ShieldCheck} label="Deposit" value={r.depositStatus} />
                </div>
                {r.reservedAt && (
                  // reservedAt is a full ISO timestamp; format the date portion
                  // deterministically (pinned locale + midday) for stable SSR.
                  <p className="text-base-content/50 text-xs">Reserved {formatShortDate(r.reservedAt.slice(0, 10))}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
