"use client";

import { APPLY_STEP2_BLOCK_NAMES, type ApplyStep2Blok } from "@/lib/storyblok/apply-step2";

import type { ApplicationWizardForm } from "../application-wizard";
import { Step2ConnectionBlok } from "./step2-connection";

interface Step2SectionsProps {
  sections: ApplyStep2Blok[];
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step2Sections({ sections, form, errors }: Step2SectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_STEP2_BLOCK_NAMES.connection:
            return <Step2ConnectionBlok key={blok._uid} blok={blok} form={form} errors={errors} />;
          default:
            return null;
        }
      })}
    </>
  );
}
