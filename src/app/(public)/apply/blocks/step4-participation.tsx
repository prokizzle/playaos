"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { useStore } from "@tanstack/react-store";

import { APPLY_STEP4_DEFAULTS, type ApplyStep4Blok, blokText } from "@/lib/storyblok/apply-step4";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step4ParticipationBlokProps {
  blok: ApplyStep4Blok;
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step4ParticipationBlok({ blok, form, errors }: Step4ParticipationBlokProps) {
  const d = APPLY_STEP4_DEFAULTS.participation;
  const headerEmoji = blokText(blok, "header_emoji", d.header_emoji);
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const buildLabel = blokText(blok, "build_label", d.build_label);
  const buildHelper = blokText(blok, "build_helper", d.build_helper);
  const buildYes = blokText(blok, "build_yes", d.build_yes);
  const buildNo = blokText(blok, "build_no", d.build_no);
  const buildSkillsLabel = blokText(blok, "build_skills_label", d.build_skills_label);
  const buildSkillsPlaceholder = blokText(blok, "build_skills_placeholder", d.build_skills_placeholder);
  const strikeLabel = blokText(blok, "strike_label", d.strike_label);
  const strikeHelper = blokText(blok, "strike_helper", d.strike_helper);
  const strikeYes = blokText(blok, "strike_yes", d.strike_yes);
  const strikeNo = blokText(blok, "strike_no", d.strike_no);
  const strikeHelpLabel = blokText(blok, "strike_help_label", d.strike_help_label);
  const strikeHelpPlaceholder = blokText(blok, "strike_help_placeholder", d.strike_help_placeholder);

  const buildAvailable = useStore(form.store, (s) => s.values.build_available);
  const strikeAvailable = useStore(form.store, (s) => s.values.strike_available);

  return (
    <div className="space-y-6" {...storyblokEditable(blok as SbBlokData)}>
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">{headerEmoji}</span>
        <h2 className="mt-2 font-bold text-xl">{title}</h2>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      {/* Build section */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">{buildLabel}</legend>
        <p className="mb-2 text-base-content/60 text-sm">{buildHelper}</p>
        <form.Field name="build_available">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="build_available"
                  className="radio radio-primary"
                  checked={state.value === true}
                  onChange={() => handleChange(true)}
                />
                <span>{buildYes}</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="build_available"
                  className="radio radio-primary"
                  checked={state.value === false}
                  onChange={() => handleChange(false)}
                />
                <span>{buildNo}</span>
              </label>
            </div>
          )}
        </form.Field>
      </fieldset>

      {/* Build details - conditional */}
      {buildAvailable && (
        <div className="space-y-4 border-primary/20 border-l-4 pl-4">
          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content">{buildSkillsLabel}</legend>
            <form.Field name="build_skills">
              {({ state, handleChange, handleBlur }) => (
                <textarea
                  className={`textarea textarea-bordered w-full border-base-300 ${errors.build_skills ? "textarea-error" : ""}`}
                  rows={2}
                  placeholder={buildSkillsPlaceholder}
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
        <legend className="fieldset-legend text-base-content">{strikeLabel}</legend>
        <p className="mb-2 text-base-content/60 text-sm">{strikeHelper}</p>
        <form.Field name="strike_available">
          {({ state, handleChange }) => (
            <div className="flex gap-4">
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="strike_available"
                  className="radio radio-primary"
                  checked={state.value === true}
                  onChange={() => handleChange(true)}
                />
                <span>{strikeYes}</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input
                  type="radio"
                  name="strike_available"
                  className="radio radio-primary"
                  checked={state.value === false}
                  onChange={() => handleChange(false)}
                />
                <span>{strikeNo}</span>
              </label>
            </div>
          )}
        </form.Field>
      </fieldset>

      {/* Strike details - conditional */}
      {strikeAvailable && (
        <div className="space-y-4 border-primary/20 border-l-4 pl-4">
          <fieldset className="fieldset">
            <legend className="fieldset-legend text-base-content">{strikeHelpLabel}</legend>
            <form.Field name="strike_help">
              {({ state, handleChange, handleBlur }) => (
                <textarea
                  className={`textarea textarea-bordered w-full border-base-300 ${errors.strike_help ? "textarea-error" : ""}`}
                  rows={2}
                  placeholder={strikeHelpPlaceholder}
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
