"use client";

import { APPLY_STEP0_BLOCK_NAMES, type ApplyStep0Blok } from "@/lib/storyblok/apply-step0";

import type { ApplicationWizardForm } from "../application-wizard";
import { Step0AcknowledgmentBlock } from "./step0-acknowledgment";
import { Step0Commitments } from "./step0-commitments";
import { Step0Dues } from "./step0-dues";
import { Step0Hero } from "./step0-hero";
import { Step0Warning } from "./step0-warning";
import { Step0WhatWeDo } from "./step0-what-we-do";

interface Step0SectionsProps {
  sections: ApplyStep0Blok[];
  form: ApplicationWizardForm;
  errors: Record<string, string>;
}

export function Step0Sections({ sections, form, errors }: Step0SectionsProps) {
  return (
    <div className="space-y-6">
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_STEP0_BLOCK_NAMES.hero:
            return <Step0Hero key={blok._uid} blok={blok} />;
          case APPLY_STEP0_BLOCK_NAMES.what_we_do:
            return <Step0WhatWeDo key={blok._uid} blok={blok} />;
          case APPLY_STEP0_BLOCK_NAMES.commitments:
            return <Step0Commitments key={blok._uid} blok={blok} />;
          case APPLY_STEP0_BLOCK_NAMES.dues:
            return <Step0Dues key={blok._uid} blok={blok} />;
          case APPLY_STEP0_BLOCK_NAMES.warning:
            return <Step0Warning key={blok._uid} blok={blok} />;
          case APPLY_STEP0_BLOCK_NAMES.acknowledgment:
            return <Step0AcknowledgmentBlock key={blok._uid} blok={blok} form={form} errors={errors} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
