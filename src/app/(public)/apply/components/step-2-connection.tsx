"use client";

import { useStore } from "@tanstack/react-store";
import { Link2 } from "lucide-react";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step2ConnectionProps {
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step2Connection({ form, errors }: Step2ConnectionProps) {
  const burningManBefore = useStore(form.store, (s) => s.values.burning_man_before);

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <Link2 className="mx-auto h-10 w-10 text-primary" />
        <h2 className="mt-2 font-bold text-xl">Your connection to us</h2>
        <p className="text-base-content/60 text-sm">Tell us how you found the camp</p>
      </div>

      {/* How heard textarea */}
      <fieldset className="fieldset">
        <label htmlFor="how_heard" className="fieldset-legend text-base-content">
          How did you hear about us?
        </label>
        <form.Field name="how_heard">
          {({ state, handleChange, handleBlur }) => (
            <textarea
              id="how_heard"
              className={`textarea textarea-bordered w-full border-base-300 ${errors.how_heard ? "textarea-error" : ""}`}
              rows={3}
              placeholder="Tell us how you found out about the camp..."
              value={state.value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
            />
          )}
        </form.Field>
        {errors.how_heard && <p className="label text-error text-sm">{errors.how_heard}</p>}
      </fieldset>

      {/* Burning Man before radio */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">Have you been to Burning Man before?</legend>
        <form.Field name="burning_man_before">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="burning_man_before"
                  className="radio radio-primary"
                  checked={state.value === "yes"}
                  onChange={() => handleChange("yes")}
                />
                <span>Yes</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="burning_man_before"
                  className="radio radio-primary"
                  checked={state.value === "no"}
                  onChange={() => handleChange("no")}
                />
                <span>No</span>
              </label>
            </div>
          )}
        </form.Field>
        {errors.burning_man_before && <p className="label text-error text-sm">{errors.burning_man_before}</p>}
      </fieldset>

      {/* Which years - conditional */}
      {burningManBefore === "yes" && (
        <fieldset className="fieldset border-primary/20 border-l-4 pl-4">
          <legend className="fieldset-legend text-base-content">Which years have you attended?</legend>
          <form.Field name="burning_man_years">
            {({ state, handleChange, handleBlur }) => (
              <input
                type="text"
                className="input input-bordered w-full border-base-300"
                placeholder="e.g., 2019, 2022, 2023"
                value={state.value}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={handleBlur}
              />
            )}
          </form.Field>
        </fieldset>
      )}

      {/* First-timer alert */}
      {burningManBefore === "no" && (
        <div role="alert" className="alert alert-info">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            className="h-6 w-6 shrink-0 stroke-current"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span>Welcome! We love first-timers. Our camp will help you prepare for your first burn.</span>
        </div>
      )}
    </div>
  );
}
