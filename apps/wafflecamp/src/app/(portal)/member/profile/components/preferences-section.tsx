"use client";

import { useSelector } from "@tanstack/react-store";

import type { ProfileFormInstance } from "../profile.types";
import { teamOptions } from "../profile-form.constants";
import { toggleTeamInterest } from "../profile-form.utils";
import { ProfileCollapsibleSection } from "./profile-collapsible-section";

interface PreferencesSectionProps {
  form: ProfileFormInstance;
}

export function PreferencesSection({ form }: PreferencesSectionProps): React.ReactElement {
  const watchedValues = useSelector(form.store, (state) => state.values);

  return (
    <ProfileCollapsibleSection title="Preferences">
      <form.Field name="cook_or_clean_preference">
        {({ state, handleChange, handleBlur }) => (
          <fieldset className="fieldset">
            <label htmlFor="cook_or_clean_preference" className="fieldset-legend">
              Cook or Clean Preference
            </label>
            <select
              id="cook_or_clean_preference"
              className="select select-bordered w-full"
              value={state.value}
              onChange={(event) => handleChange(event.target.value as "cook" | "clean" | "no_preference")}
              onBlur={handleBlur}
            >
              <option value="">Select preference</option>
              <option value="cook">Cook</option>
              <option value="clean">Clean/Serve</option>
              <option value="no_preference">No preference</option>
            </select>
          </fieldset>
        )}
      </form.Field>

      <fieldset className="fieldset mt-4">
        <legend className="fieldset-legend">Camp Interests</legend>
        <p className="mb-2 text-base-content/60 text-sm">
          Which areas of camp would you like to help with? (Select all that apply)
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {teamOptions.map((team) => {
            const interests = watchedValues.team_interests || [];
            const checked = interests.includes(team.id);
            return (
              <label
                key={team.id}
                className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-base-200/50"
              >
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm mt-0.5"
                  checked={checked}
                  onChange={(event) => {
                    const current = form.getFieldValue("team_interests") || [];
                    form.setFieldValue("team_interests", toggleTeamInterest(current, team.id, event.target.checked));
                  }}
                />
                <div>
                  <span className="font-medium text-sm">{team.label}</span>
                  <p className="text-base-content/50 text-xs">{team.description}</p>
                </div>
              </label>
            );
          })}
        </div>
      </fieldset>
    </ProfileCollapsibleSection>
  );
}
