"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { useStore } from "@tanstack/react-store";

import { RichText } from "@/components/storyblok-richtext";
import { APPLY_STEP0_DEFAULTS, type ApplyStep0Blok, blokText } from "@/lib/storyblok/apply-step0";
import { blokRichText } from "@/lib/storyblok/richtext";

import type { ApplicationWizardForm } from "../application-wizard";

interface Step0AcknowledgmentBlockProps {
  blok: ApplyStep0Blok;
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step0AcknowledgmentBlock({ blok, form, errors }: Step0AcknowledgmentBlockProps) {
  const isAcknowledged = useStore(form.store, (s) => s.values.acknowledged_expectations);

  const label = blokText(blok, "label", APPLY_STEP0_DEFAULTS.acknowledgment.label);
  const descriptionHtml = blokRichText(blok, "description", APPLY_STEP0_DEFAULTS.acknowledgment.description);
  const readyMessage = blokText(blok, "ready_message", APPLY_STEP0_DEFAULTS.acknowledgment.ready_message);

  return (
    <div {...storyblokEditable(blok as SbBlokData)}>
      <fieldset className="fieldset">
        <form.Field name="acknowledged_expectations">
          {({ state, handleChange, handleBlur }) => (
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={state.value}
                onChange={(e) => handleChange(e.target.checked)}
                onBlur={handleBlur}
                className={`checkbox checkbox-primary mt-0.5 ${errors.acknowledged_expectations ? "checkbox-error" : ""}`}
              />
              <span className="text-sm">
                <span className="font-medium">{label}</span>
                <br />
                <RichText html={descriptionHtml} className="inline text-base-content/60" />
              </span>
            </label>
          )}
        </form.Field>
        {errors.acknowledged_expectations && (
          <p className="mt-1 text-error text-sm">{errors.acknowledged_expectations}</p>
        )}
      </fieldset>

      {isAcknowledged && (
        <div className="mt-6 rounded-lg border border-success/30 bg-success/10 p-3 text-center">
          <p className="font-medium text-sm text-success">{readyMessage}</p>
        </div>
      )}
    </div>
  );
}
