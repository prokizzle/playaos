"use client";

import { useSelector } from "@tanstack/react-store";

import type { ProfileFormInstance } from "../profile.types";
import { dietaryOptions } from "../profile-form.constants";
import { toggleDietaryRestriction } from "../profile-form.utils";
import { ProfileCollapsibleSection } from "./profile-collapsible-section";

interface DietaryRestrictionsSectionProps {
  form: ProfileFormInstance;
}

export function DietaryRestrictionsSection({ form }: DietaryRestrictionsSectionProps): React.ReactElement {
  const watchedValues = useSelector(form.store, (state) => state.values);

  return (
    <ProfileCollapsibleSection title="Dietary Restrictions">
      <p className="text-base-content/60 text-sm">
        We always have vegan/vegetarian and gluten-free options for our meals, but we need exact headcounts to make sure
        everyone is covered. Please select all that apply.
      </p>
      <div className="space-y-4">
        <div className="grid gap-2 md:grid-cols-3">
          {dietaryOptions.map((option) => (
            <div key={option.id} className="flex items-center space-x-2">
              <input
                type="checkbox"
                id={option.id}
                className="checkbox"
                checked={(watchedValues.dietary_restrictions || []).includes(option.id)}
                onChange={(event) => {
                  const current = form.getFieldValue("dietary_restrictions") || [];
                  form.setFieldValue(
                    "dietary_restrictions",
                    toggleDietaryRestriction(current, option.id, event.target.checked),
                  );
                }}
              />
              <label htmlFor={option.id}>{option.label}</label>
            </div>
          ))}
        </div>

        <form.Field name="other_allergies">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="other_allergies">
                Other Allergies or Restrictions
              </label>
              <input
                id="other_allergies"
                placeholder="e.g., shellfish, soy, sesame"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>

        <div className="flex items-center space-x-2">
          <input
            type="checkbox"
            id="has_epipen"
            className="checkbox"
            checked={watchedValues.has_epipen}
            onChange={(event) => form.setFieldValue("has_epipen", event.target.checked)}
          />
          <label htmlFor="has_epipen">I carry an epipen</label>
        </div>
      </div>
    </ProfileCollapsibleSection>
  );
}
