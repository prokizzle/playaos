"use client";

import { type JSX, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import type { AdminBikeInterestInput } from "@/app/(portal)/admin/members/actions";
import type { Result } from "@/lib/errors/result";
import { BIKE_TYPES } from "@/lib/queries/bike-interest";

export interface AdminMemberLogisticsPanelActions {
  adminSetBikeInterest: (profileId: string, input: AdminBikeInterestInput) => Promise<Result<{ year: number }>>;
}

interface AdminMemberLogisticsPanelProps {
  memberId: string;
  wantsBikeRental: boolean | null;
  bikeTypePreference: string | null;
  actions: AdminMemberLogisticsPanelActions;
}

export function AdminMemberLogisticsPanel({
  memberId,
  wantsBikeRental,
  bikeTypePreference,
  actions,
}: AdminMemberLogisticsPanelProps): JSX.Element {
  const router = useRouter();
  const [wants, setWants] = useState<boolean | null>(wantsBikeRental);
  const [bikeType, setBikeType] = useState(bikeTypePreference ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSave() {
    if (wants === null) {
      setError("Choose whether they want a bike rental");
      return;
    }
    setLoading(true);
    setError(null);
    setSuccess(false);

    const input: AdminBikeInterestInput =
      wants === true
        ? { wants_bike_rental: true, bike_type_preference: bikeType as (typeof BIKE_TYPES)[number] }
        : { wants_bike_rental: false };

    try {
      const result = await actions.adminSetBikeInterest(memberId, input);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSuccess(true);
      router.refresh();
    } catch {
      setError("Couldn't save bike preference. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card mb-6 bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="card-title text-lg">Logistics</h2>
        <p className="text-base-content/60 text-sm">Bike interest and ops shortcuts</p>
      </div>
      <div className="card-body space-y-4">
        {error && (
          <div role="alert" className="alert alert-error">
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div role="status" className="alert alert-success">
            <span>Bike interest saved</span>
          </div>
        )}

        <fieldset className="fieldset">
          <legend className="fieldset-legend">Bike rental interest</legend>
          <div className="flex flex-wrap gap-3">
            <label className="label cursor-pointer gap-2">
              <input
                type="radio"
                className="radio radio-sm"
                name="admin-bike-wants"
                checked={wants === true}
                onChange={() => setWants(true)}
              />
              <span className="label-text">Wants bike</span>
            </label>
            <label className="label cursor-pointer gap-2">
              <input
                type="radio"
                className="radio radio-sm"
                name="admin-bike-wants"
                checked={wants === false}
                onChange={() => {
                  setWants(false);
                  setBikeType("");
                }}
              />
              <span className="label-text">No bike</span>
            </label>
          </div>
        </fieldset>

        {wants === true && (
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="admin-bike-type">
              Bike type
            </label>
            <select
              id="admin-bike-type"
              className="select select-bordered w-full max-w-xs bg-base-200"
              value={bikeType}
              onChange={(e) => setBikeType(e.target.value)}
            >
              <option value="">Select…</option>
              {BIKE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </fieldset>
        )}

        <button
          type="button"
          className="btn btn-primary btn-sm w-fit"
          disabled={loading || wants === null || (wants === true && !bikeType)}
          onClick={handleSave}
        >
          {loading ? "Saving…" : "Save bike interest"}
        </button>

        <div className="flex flex-wrap gap-2 pt-2">
          <Link href="/admin/bikes" className="btn btn-ghost btn-sm">
            Bikes admin
          </Link>
          <Link href="/admin/shifts" className="btn btn-ghost btn-sm">
            Shifts
          </Link>
          <Link href="/admin/meetings" className="btn btn-ghost btn-sm">
            Meetings
          </Link>
          <Link href="/admin/tickets" className="btn btn-ghost btn-sm">
            Tickets
          </Link>
        </div>
      </div>
    </div>
  );
}
