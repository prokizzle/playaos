"use client";

import { APPLY_STEP0_DEFAULTS, applyStep0BlokText as blokText, type ApplyStep0Blok } from "@/lib/sanity/apply";

export function Step0Hero({ blok }: { blok: ApplyStep0Blok }) {
  const title = blokText(blok, "title", APPLY_STEP0_DEFAULTS.hero.title);
  const subtitle = blokText(blok, "subtitle", APPLY_STEP0_DEFAULTS.hero.subtitle);

  return (
    <div>
      <h2 className="font-semibold text-xl">{title}</h2>
      <p className="text-base-content/60 text-sm">{subtitle}</p>
    </div>
  );
}
