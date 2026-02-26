"use client";

import { APPLY_STEP4_BLOCK_NAMES, type ApplyStep4Blok } from "@/lib/storyblok/apply-step4";

import type { ApplicationWizardForm } from "../application-wizard";
import { Step4ParticipationBlok } from "./step4-participation";

interface Step4SectionsProps {
  sections: ApplyStep4Blok[];
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step4Sections({ sections, form, errors }: Step4SectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_STEP4_BLOCK_NAMES.participation:
            return <Step4ParticipationBlok key={blok._uid} blok={blok} form={form} errors={errors} />;
          default:
            return null;
        }
      })}
    </>
  );
}
