"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import type { Result } from "@/lib/errors/result";
import type { BikeInterestRow } from "@/lib/queries/bike-interest";

export interface BikeInterestSectionActions {
  nudgeUnansweredBikeInterest: () => Promise<Result<{ sent: number; failed: number }>>;
}

interface BikeInterestSectionProps {
  year: number;
  rows: BikeInterestRow[];
  actions: BikeInterestSectionActions;
  loadError?: boolean;
}

const sortInterested = (a: BikeInterestRow, b: BikeInterestRow): number => {
  if (a.arrival_date && !b.arrival_date) return -1;
  if (!a.arrival_date && b.arrival_date) return 1;
  if (a.arrival_date && b.arrival_date && a.arrival_date !== b.arrival_date) {
    return a.arrival_date < b.arrival_date ? -1 : 1;
  }
  return (a.profiles?.name ?? "").localeCompare(b.profiles?.name ?? "");
};

type NudgeState =
  | { status: "idle"; message: null }
  | { status: "sending"; message: null }
  | { status: "done"; message: string }
  | { status: "error"; message: string };

const IDLE_NUDGE: NudgeState = { status: "idle", message: null };

// Legacy or unexpected DB values surface here as bare strings; render a
// neutral placeholder rather than an empty badge.
const labelForType = (type: string | null): string => {
  if (type === "ebike") return "ebike";
  if (type === "pedal") return "pedal";
  return "—";
};

const canNudgeBikeInterest = (row: BikeInterestRow): boolean =>
  // Guard `row.profiles` first — a null FK join would otherwise crash the
  // stat reduction below when reading `row.profiles.first_name`.
  row.profiles !== null &&
  row.wants_bike_rental === null &&
  row.attendance_response !== null &&
  row.attendance_response !== "not_attending" &&
  row.transport_mode !== null &&
  (row.shelter_wizard_done === true || row.has_confirmed_shelter) &&
  // Members with unsigned required docs are blocked by the member layout's
  // DocumentSigningGate, so the email link would land them on the doc gate
  // rather than the bike survey. Exclude them from the nudge.
  !row.has_unsigned_documents &&
  row.profiles.onboarding_password_done === true &&
  !!row.profiles.first_name &&
  !!row.profiles.last_name &&
  !!row.profiles.phone &&
  !!row.profiles.emergency_contact_name &&
  !!row.profiles.emergency_contact_phone &&
  !!row.profiles.dietary_restrictions?.length &&
  !!row.profiles.tshirt_size;

export function BikeInterestSection({ year, rows, actions, loadError = false }: BikeInterestSectionProps) {
  const router = useRouter();
  const [nudge, setNudge] = useState<NudgeState>(IDLE_NUDGE);

  const counts = rows.reduce(
    (acc, r) => {
      if (r.wants_bike_rental === true) {
        acc.interested.push(r);
        if (r.bike_type_preference === "ebike") acc.ebike++;
        else if (r.bike_type_preference === "pedal") acc.pedal++;
      } else if (canNudgeBikeInterest(r)) {
        acc.unanswered++;
      }
      return acc;
    },
    { interested: [] as BikeInterestRow[], ebike: 0, pedal: 0, unanswered: 0 },
  );
  const { interested, ebike, pedal, unanswered } = counts;
  const topFive = [...interested].sort(sortInterested).slice(0, 5);

  const handleNudge = async () => {
    if (!confirm(`Send a reminder to ${unanswered} ready members?`)) return;
    setNudge({ status: "sending", message: null });
    try {
      const result = await actions.nudgeUnansweredBikeInterest();
      if (!result.success) {
        setNudge({ status: "error", message: result.error });
        return;
      }
      const message = `Sent ${result.data.sent}${result.data.failed > 0 ? `, ${result.data.failed} failed` : ""}`;
      setNudge({ status: "done", message });
      router.refresh();
    } catch (err) {
      setNudge({ status: "error", message: err instanceof Error ? err.message : "Failed to send" });
    }
  };

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Bike Interest — {year}</h2>
        <p className="text-base-content/60 text-sm">
          {interested.length} of {rows.length} members interested · {unanswered} ready to nudge
        </p>
      </div>
      <div className="card-body">
        {loadError && (
          <div role="alert" className="alert alert-warning text-sm">
            Couldn't load bike interest data. Try refreshing.
          </div>
        )}
        <div className="flex flex-wrap gap-6">
          <Stat n={interested.length} label="interested" />
          <Stat n={ebike} label="ebike" />
          <Stat n={pedal} label="pedal" />
          <Stat n={unanswered} label="ready to nudge" />
        </div>

        {topFive.length > 0 && (
          <ul className="mt-4 divide-y divide-base-300">
            {topFive.map((r) => (
              <li key={r.user_id} className="flex items-center justify-between py-2">
                <span data-testid="bike-interest-name" className="text-sm">
                  {r.profiles?.name ?? "—"}
                </span>
                <span className="badge badge-sm">{labelForType(r.bike_type_preference)}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Link className="link link-primary text-sm" href="/admin/bikes/all-responses">
            See all responses →
          </Link>
          {unanswered > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-outline ml-auto"
              onClick={handleNudge}
              disabled={nudge.status === "sending"}
            >
              {nudge.status === "sending" ? "Sending…" : `Nudge ready (${unanswered})`}
            </button>
          )}
        </div>
        {nudge.message && (
          <div
            role="alert"
            className={`alert ${nudge.status === "error" ? "alert-error" : "alert-success"} mt-2 text-sm`}
          >
            {nudge.message}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="flex flex-col">
      <span className="font-bold text-2xl leading-none">{n}</span>
      <span className="text-base-content/60 text-xs uppercase tracking-wider">{label}</span>
    </div>
  );
}
