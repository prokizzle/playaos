"use client";

import { useEffect, useState } from "react";

const FIELD_MIN = 50;

function CharCount({ value }: { value: string }) {
  const count = value.trim().length;
  const met = count >= FIELD_MIN;
  return (
    <p
      className={`text-xs transition-colors duration-300 ${
        met ? "text-success" : count === 0 ? "text-base-content/40" : "text-error"
      }`}
    >
      {count}/{FIELD_MIN} minimum characters
    </p>
  );
}

import { APPLY_STEP5_DEFAULTS, type ApplyStep5Blok, blokText } from "@/lib/storyblok/apply-step5";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step5AboutBlokProps {
  blok: ApplyStep5Blok;
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

// Parse existing about_yourself into two parts if it contains our markers
function parseExistingResponse(text: string): { whyBurningMan: string; whatYoullBring: string } {
  if (text.includes("**Why Burning Man:**") && text.includes("**What I'll bring:**")) {
    const parts = text.split("**What I'll bring:**");
    const whyPart = parts[0].replace("**Why Burning Man:**", "").trim();
    const bringPart = parts[1]?.trim() || "";
    return { whyBurningMan: whyPart, whatYoullBring: bringPart };
  }
  // Legacy single-field response - put it all in the first field
  return { whyBurningMan: text, whatYoullBring: "" };
}

export function Step5AboutBlok({ blok, form, errors }: Step5AboutBlokProps) {
  const d = APPLY_STEP5_DEFAULTS.about;
  const headerEmoji = blokText(blok, "header_emoji", d.header_emoji);
  const title = blokText(blok, "title", d.title);
  const subtitle = blokText(blok, "subtitle", d.subtitle);
  const whyBmLabel = blokText(blok, "why_bm_label", d.why_bm_label);
  const whyBmHelper = blokText(blok, "why_bm_helper", d.why_bm_helper);
  const whyBmPlaceholder = blokText(blok, "why_bm_placeholder", d.why_bm_placeholder);
  const whatBringLabel = blokText(blok, "what_bring_label", d.what_bring_label);
  const whatBringHelper = blokText(blok, "what_bring_helper", d.what_bring_helper);
  const whatBringPlaceholder = blokText(blok, "what_bring_placeholder", d.what_bring_placeholder);
  const _errorMessage = blokText(blok, "error_message", d.error_message);
  const principlesText = blokText(blok, "principles_text", d.principles_text);
  const principlesLinkText = blokText(blok, "principles_link_text", d.principles_link_text);
  const principlesUrl = blokText(blok, "principles_url", d.principles_url);

  const existingValue = form.getFieldValue("about_yourself") || "";
  const parsed = parseExistingResponse(existingValue);
  const [whyBurningMan, setWhyBurningMan] = useState(parsed.whyBurningMan);
  const [whatYoullBring, setWhatYoullBring] = useState(parsed.whatYoullBring);

  // Combine both fields into the single about_yourself field
  useEffect(() => {
    const combined =
      whyBurningMan || whatYoullBring
        ? `**Why Burning Man:** ${whyBurningMan}\n\n**What I'll bring:** ${whatYoullBring}`
        : "";
    form.setFieldValue("about_yourself", combined);
  }, [whyBurningMan, whatYoullBring, form]);

  // Render principles text with embedded link
  const principlesParts = principlesText.split("{link}");
  const principlesContent =
    principlesParts.length === 2 ? (
      <>
        {principlesParts[0]}
        <a href={principlesUrl} target="_blank" rel="noopener noreferrer" className="link link-primary">
          {principlesLinkText}
        </a>
        {principlesParts[1]}
      </>
    ) : (
      principlesText
    );

  return (
    <div className="space-y-6">
      {/* Step header */}
      <div className="text-center">
        <span className="text-4xl">{headerEmoji}</span>
        <h2 className="mt-2 font-bold text-xl">{title}</h2>
        <p className="text-base-content/60 text-sm">{subtitle}</p>
      </div>

      {/* Why Burning Man */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">{whyBmLabel}</legend>
        <p className="mb-2 text-base-content/60 text-sm">{whyBmHelper}</p>
        <textarea
          className={`textarea textarea-bordered w-full transition-colors duration-300 ${
            whyBurningMan.trim().length >= FIELD_MIN
              ? "textarea-success"
              : whyBurningMan.length > 0
                ? "textarea-error"
                : ""
          }`}
          rows={3}
          placeholder={whyBmPlaceholder}
          value={whyBurningMan}
          onChange={(e) => setWhyBurningMan(e.target.value)}
        />
        <CharCount value={whyBurningMan} />
      </fieldset>

      {/* What you'll bring */}
      <fieldset className="fieldset">
        <legend className="fieldset-legend text-base-content">{whatBringLabel}</legend>
        <p className="mb-2 text-base-content/60 text-sm">{whatBringHelper}</p>
        <textarea
          className={`textarea textarea-bordered w-full transition-colors duration-300 ${
            whatYoullBring.trim().length >= FIELD_MIN
              ? "textarea-success"
              : whatYoullBring.length > 0
                ? "textarea-error"
                : ""
          }`}
          rows={3}
          placeholder={whatBringPlaceholder}
          value={whatYoullBring}
          onChange={(e) => setWhatYoullBring(e.target.value)}
        />
        <CharCount value={whatYoullBring} />
      </fieldset>

      {errors.about_yourself && (
        <div role="alert" className="alert alert-error">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 stroke-current"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span>{errors.about_yourself}</span>
        </div>
      )}

      {/* Principles checkbox */}
      <fieldset className="fieldset">
        <form.Field name="agrees_to_principles">
          {({ state, handleChange }) => (
            <label className="label cursor-pointer justify-start gap-3">
              <input
                type="checkbox"
                className="checkbox checkbox-primary"
                checked={state.value}
                onChange={(e) => handleChange(e.target.checked)}
              />
              <span className="label-text">{principlesContent}</span>
            </label>
          )}
        </form.Field>
        {errors.agrees_to_principles && <p className="label text-error text-sm">{errors.agrees_to_principles}</p>}
      </fieldset>
    </div>
  );
}
