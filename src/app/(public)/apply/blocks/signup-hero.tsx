"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { APPLY_SIGNUP_DEFAULTS, type ApplySignupBlok, blokText } from "@/lib/storyblok/apply-signup";

export function SignupHero({ blok }: { blok: ApplySignupBlok }) {
  const title = blokText(blok, "title", APPLY_SIGNUP_DEFAULTS.hero.title);
  const subtitle = blokText(blok, "subtitle", APPLY_SIGNUP_DEFAULTS.hero.subtitle);

  return (
    <div className="text-center" {...storyblokEditable(blok as SbBlokData)}>
      <h1 className="mb-2 font-bold text-3xl">{title}</h1>
      <p className="text-base-content/80">{subtitle}</p>
    </div>
  );
}
