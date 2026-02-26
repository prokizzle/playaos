"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { APPLY_STEP0_DEFAULTS, type ApplyStep0Blok, blokText } from "@/lib/storyblok/apply-step0";

export function Step0Hero({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.hero.title);
  const subtitle = blokText(blok, "subtitle", APPLY_STEP0_DEFAULTS.hero.subtitle);

  return (
    <div {...storyblokEditable(blok as SbBlokData)}>
      <h2 className="font-semibold text-xl">{title}</h2>
      <p className="text-base-content/60 text-sm">{subtitle}</p>
    </div>
  );
}
