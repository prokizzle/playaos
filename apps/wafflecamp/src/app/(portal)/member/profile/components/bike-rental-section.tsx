"use client";

import { useSelector } from "@tanstack/react-store";

import type { ProfileFormInstance } from "../profile.types";
import { ProfileCollapsibleSection } from "./profile-collapsible-section";

interface BikeRentalSectionProps {
  form: ProfileFormInstance;
}

export function BikeRentalSection({ form }: BikeRentalSectionProps): React.ReactElement {
  const wantsBikeRental = useSelector(form.store, (state) => state.values.wants_bike_rental);
  const watchedValues = useSelector(form.store, (state) => state.values);

  return (
    <ProfileCollapsibleSection title="Bike Rental">
      <div className="space-y-4">
        <div className="flex items-center space-x-2">
          <input
            type="checkbox"
            id="wants_bike_rental"
            className="checkbox"
            checked={wantsBikeRental}
            onChange={(event) => {
              form.setFieldValue("wants_bike_rental", event.target.checked);
              if (!event.target.checked) {
                form.setFieldValue("bike_type_preference", undefined);
              }
            }}
          />
          <label htmlFor="wants_bike_rental">I&apos;m interested in renting a bike</label>
        </div>

        {wantsBikeRental && (
          <fieldset className="fieldset ml-6">
            <legend className="fieldset-legend">Bike Type Preference</legend>
            <div className="space-y-2">
              <label className="label cursor-pointer justify-start gap-3">
                <input
                  type="radio"
                  name="bike_type_preference"
                  className="radio radio-primary"
                  checked={watchedValues.bike_type_preference === "ebike"}
                  onChange={() => form.setFieldValue("bike_type_preference", "ebike")}
                />
                <span>E-bike (electric)</span>
              </label>
              <label className="label cursor-pointer justify-start gap-3">
                <input
                  type="radio"
                  name="bike_type_preference"
                  className="radio radio-primary"
                  checked={watchedValues.bike_type_preference === "pedal"}
                  onChange={() => form.setFieldValue("bike_type_preference", "pedal")}
                />
                <span>Regular pedal bike</span>
              </label>
            </div>
          </fieldset>
        )}
      </div>
    </ProfileCollapsibleSection>
  );
}
