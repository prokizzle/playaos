"use client";

import { APPLY_STEP5_BLOCK_NAMES, type ApplyStep5Blok } from "@/lib/storyblok/apply-step5";

import type { ApplicationWizardForm } from "../application-wizard";
import { Step5AboutBlok } from "./step5-about";

interface Step5SectionsProps {
  sections: ApplyStep5Blok[];
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step5Sections({ sections, form, errors }: Step5SectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_STEP5_BLOCK_NAMES.about:
            return <Step5AboutBlok key={blok._uid} blok={blok} form={form} errors={errors} />;
          default:
            return null;
        }
      })}
    </>
  );
}
