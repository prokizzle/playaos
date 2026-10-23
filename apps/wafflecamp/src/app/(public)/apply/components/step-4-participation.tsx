"use client";

import { useSelector } from "@tanstack/react-store";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step4ParticipationProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step4Participation({ form, errors }: Step4ParticipationProps) {
  const buildAvailable = useSelector(form.store, (s) => s.values.build_available);
  const strikeAvailable = useSelector(form.store, (s) => s.values.strike_available);

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">🛠️</span>
        <h2 className="mt-2 font-bold text-xl">Build & Strike</h2>
        <p className="text-base-content/60 text-sm">Help us build and break down camp</p>
      </div>

      {/* Build section */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">Can you help with build week?</legend>
        <p className="mb-2 text-base-content/60 text-sm">If yes, we'll ask about your skills</p>
        <form.Field name="build_available">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="build_available"
                  className="radio radio-primary"
                  checked={state.value === true}
                  onChange={() => handleChange(true)}
                />
                <span>Yes</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="build_available"
                  className="radio radio-primary"
                  checked={state.value === false}
                  onChange={() => handleChange(false)}
                />
                <span>No</span>
              </label>
            </div>
          )}
        </form.Field>
      </fieldset>

      {/* Build details - conditional */}
      {buildAvailable && (
        <div className="space-y-4 border-primary/20 border-l-4 pl-4">
          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content">What skills can you contribute?</legend>
            <form.Field name="build_skills">
              {({ state, handleChange, handleBlur }) => (
                <textarea
                  className={`textarea textarea-bordered w-full border-base-300 ${errors.build_skills ? "textarea-error" : ""}`}
                  rows={2}
                  placeholder="e.g., I'm good with power tools, cooking, organizing..."
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
              )}
            </form.Field>
            {errors.build_skills && <p className="label text-error text-sm">{errors.build_skills}</p>}
          </fieldset>
        </div>
      )}

      {/* Strike section */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">Can you help with strike/cleanup?</legend>
        <p className="mb-2 text-base-content/60 text-sm">If yes, we'll ask how you can help</p>
        <form.Field name="strike_available">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="strike_available"
                  className="radio radio-primary"
                  checked={state.value === true}
                  onChange={() => handleChange(true)}
                />
                <span>Yes</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="strike_available"
                  className="radio radio-primary"
                  checked={state.value === false}
                  onChange={() => handleChange(false)}
                />
                <span>No</span>
              </label>
            </div>
          )}
        </form.Field>
      </fieldset>

      {/* Strike details - conditional */}
      {strikeAvailable && (
        <div className="space-y-4 border-primary/20 border-l-4 pl-4">
          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content">How can you help with cleanup?</legend>
            <form.Field name="strike_help">
              {({ state, handleChange, handleBlur }) => (
                <textarea
                  className={`textarea textarea-bordered w-full border-base-300 ${errors.strike_help ? "textarea-error" : ""}`}
                  rows={2}
                  placeholder="e.g., I'm good at packing, cleaning, heavy lifting..."
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
              )}
            </form.Field>
            {errors.strike_help && <p className="label text-error text-sm">{errors.strike_help}</p>}
          </fieldset>
        </div>
      )}
    </div>
  );
}
