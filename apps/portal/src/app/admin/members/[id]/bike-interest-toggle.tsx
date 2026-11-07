"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

type BikeType = "ebike" | "pedal";

interface BikeInterestToggleProps {
  memberId: string;
  wantsBikeRental: boolean;
  bikeTypePreference: BikeType | null;
  // Action is passed as a prop so tests can inject a vi.fn(). The panel binds the rendered
  // event-scope token first (`setBikeInterest.bind(null, token)`), so the save writes the
  // scope the page rendered, never the one another tab selected since.
  action: (
    memberId: string,
    wantsBikeRental: boolean,
    bikeTypePreference: BikeType | null,
  ) => Promise<{ success: boolean; error?: string }>;
}

export function BikeInterestToggle({ memberId, wantsBikeRental, bikeTypePreference, action }: BikeInterestToggleProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [wants, setWants] = useState(wantsBikeRental);
  const [bikeType, setBikeType] = useState<BikeType | null>(bikeTypePreference);
  const [error, setError] = useState<string | null>(null);

  function save(nextWants: boolean, nextBikeType: BikeType | null) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action(memberId, nextWants, nextBikeType);
        if (!result.success) {
          setError(result.error ?? "Failed to save bike rental interest.");
          return;
        }
        router.refresh();
      } catch {
        setError("Failed to save bike rental interest.");
      }
    });
  }

  function handleWantsChange(checked: boolean) {
    const nextBikeType = checked ? bikeType : null;
    setWants(checked);
    setBikeType(nextBikeType);
    save(checked, nextBikeType);
  }

  function handleBikeTypeChange(type: BikeType) {
    setBikeType(type);
    save(wants, type);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id="admin-wants-bike-rental"
          className="checkbox"
          checked={wants}
          disabled={isPending}
          onChange={(e) => handleWantsChange(e.target.checked)}
        />
        <label htmlFor="admin-wants-bike-rental">Interested in renting a bike</label>
      </div>

      {wants && (
        <fieldset className="fieldset ml-6">
          <legend className="fieldset-legend">Bike Type Preference</legend>
          <div className="space-y-2">
            <label className="label cursor-pointer justify-start gap-3">
              <input
                type="radio"
                name="admin_bike_type_preference"
                className="radio radio-primary"
                checked={bikeType === "ebike"}
                disabled={isPending}
                onChange={() => handleBikeTypeChange("ebike")}
              />
              <span>E-bike (electric)</span>
            </label>
            <label className="label cursor-pointer justify-start gap-3">
              <input
                type="radio"
                name="admin_bike_type_preference"
                className="radio radio-primary"
                checked={bikeType === "pedal"}
                disabled={isPending}
                onChange={() => handleBikeTypeChange("pedal")}
              />
              <span>Regular pedal bike</span>
            </label>
          </div>
        </fieldset>
      )}

      {error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
