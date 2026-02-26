"use client";

import { APPLY_SIGNUP_DEFAULTS, applySignupBlokText as blokText, type ApplySignupBlok } from "@/lib/sanity/apply";

export function SignupHero({ blok }: { blok: ApplySignupBlok }) {
  const title = blokText(blok, "title", APPLY_SIGNUP_DEFAULTS.hero.title);
  const subtitle = blokText(blok, "subtitle", APPLY_SIGNUP_DEFAULTS.hero.subtitle);

  return (
    <div className="text-center">
      <h1 className="mb-2 font-bold text-3xl">{title}</h1>
      <p className="text-base-content/80">{subtitle}</p>
    </div>
  );
}
