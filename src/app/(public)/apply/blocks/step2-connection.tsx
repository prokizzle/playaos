"use client";

import { type SbBlokData, storyblokEditable } from "@/lib/cms-compat";
import { useStore } from "@tanstack/react-store";

import { APPLY_STEP2_DEFAULTS, type ApplyStep2Blok, blokText } from "@/lib/storyblok/apply-step2";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step2ConnectionBlokProps {
  blok: ApplyStep2Blok;
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step2ConnectionBlok({ blok, form, errors }: Step2ConnectionBlokProps) {
  const d = APPLY_STEP2_DEFAULTS.connection;
  const headerEmoji = blokText(blok, "header_emoji", d.header_emoji);
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const howHeardLabel = blokText(blok, "how_heard_label", d.how_heard_label);
  const howHeardPlaceholder = blokText(blok, "how_heard_placeholder", d.how_heard_placeholder);
  const bmBeforeLabel = blokText(blok, "burning_man_before_label", d.burning_man_before_label);
  const bmBeforeYes = blokText(blok, "burning_man_before_yes", d.burning_man_before_yes);
  const bmBeforeNo = blokText(blok, "burning_man_before_no", d.burning_man_before_no);
  const bmYearsLabel = blokText(blok, "burning_man_years_label", d.burning_man_years_label);
  const bmYearsPlaceholder = blokText(blok, "burning_man_years_placeholder", d.burning_man_years_placeholder);
  const firstTimerMessage = blokText(blok, "first_timer_message", d.first_timer_message);

  const burningManBefore = useStore(form.store, (s) => s.values.burning_man_before);

  return (
    <div className="space-y-6" {...storyblokEditable(blok as SbBlokData)}>
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">{headerEmoji}</span>
        <h2 className="mt-2 font-bold text-xl">{title}</h2>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      {/* How heard textarea */}
      <fieldset className="fieldset">
        <label htmlFor="how_heard" className="fieldset-legend text-base-content">
          {howHeardLabel}
        </label>
        <form.Field name="how_heard">
          {({ state, handleChange, handleBlur }) => (
            <textarea
              id="how_heard"
              className={`textarea textarea-bordered w-full border-base-300 ${errors.how_heard ? "textarea-error" : ""}`}
              rows={3}
              placeholder={howHeardPlaceholder}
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
        <legend className="fieldset-legend text-base-content">{bmBeforeLabel}</legend>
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
                <span>{bmBeforeYes}</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="burning_man_before"
                  className="radio radio-primary"
                  checked={state.value === "no"}
                  onChange={() => handleChange("no")}
                />
                <span>{bmBeforeNo}</span>
              </label>
            </div>
          )}
        </form.Field>
        {errors.burning_man_before && <p className="label text-error text-sm">{errors.burning_man_before}</p>}
      </fieldset>

      {/* Which years - conditional */}
      {burningManBefore === "yes" && (
        <fieldset className="fieldset border-primary/20 border-l-4 pl-4">
          <legend className="fieldset-legend text-base-content">{bmYearsLabel}</legend>
          <form.Field name="burning_man_years">
            {({ state, handleChange, handleBlur }) => (
              <input
                type="text"
                className="input input-bordered w-full border-base-300"
                placeholder={bmYearsPlaceholder}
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
          <span>{firstTimerMessage}</span>
        </div>
      )}
    </div>
  );
}
