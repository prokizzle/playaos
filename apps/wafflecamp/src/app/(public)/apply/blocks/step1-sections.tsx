"use client";

import { APPLY_STEP1_BLOCK_NAMES, type ApplyStep1Blok } from "@/lib/storyblok/apply-step1";

import type { ApplicationWizardForm } from "../application-wizard";
import { Step1ContactBlok } from "./step1-contact";

interface Step1SectionsProps {
  sections: ApplyStep1Blok[];
  form: ApplicationWizardForm;
  referrer: { id: string; displayName: string } | null;
  onClearReferrer: () => void;
  errors: Record<string, string>;
}

export function Step1Sections({ sections, form, referrer, onClearReferrer, errors }: Step1SectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_STEP1_BLOCK_NAMES.contact:
            return (
              <Step1ContactBlok
                key={blok._uid}
                blok={blok}
                form={form}
                referrer={referrer}
                onClearReferrer={onClearReferrer}
                errors={errors}
              />
            );
          default:
            return null;
        }
      })}
    </>
  );
}
