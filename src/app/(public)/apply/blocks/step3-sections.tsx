"use client";

import { APPLY_STEP3_BLOCK_NAMES, type ApplyStep3Blok } from "@/lib/storyblok/apply-step3";

import type { ApplicationWizardForm } from "../application-wizard";
import { Step3LogisticsBlok } from "./step3-logistics";

interface Step3SectionsProps {
  sections: ApplyStep3Blok[];
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step3Sections({ sections, form, errors }: Step3SectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_STEP3_BLOCK_NAMES.logistics:
            return <Step3LogisticsBlok key={blok._uid} blok={blok} form={form} errors={errors} />;
          default:
            return null;
        }
      })}
    </>
  );
}
