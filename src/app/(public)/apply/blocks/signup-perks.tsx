"use client";

import Image from "next/image";

import { APPLY_SIGNUP_DEFAULTS, applySignupBlokText as blokText, getPerks, type ApplySignupBlok } from "@/lib/sanity/apply";

export function SignupPerks({ blok }: { blok: ApplySignupBlok }) {
  const perks = getPerks(blok);
  const footer = blokText(blok, "footer", APPLY_SIGNUP_DEFAULTS.perks.footer);

  return (
    <div
      className="overflow-hidden rounded-lg border border-base-300/50 bg-base-100"
    >
      <div className="relative h-40 w-full">
        <Image
          src="/hero-playa.webp"
          alt="Camp at Burning Man"
          fill
          className="object-cover"
          priority
        />
      </div>
      <div className="p-4">
        <p className="mb-3 font-medium text-sm">What you get as a campmate:</p>
        <ul className="space-y-1.5 text-base-content/60 text-sm">
          {perks.map((perk, i) => (
            <li key={perk._uid ?? i} className="flex items-start gap-2">
              <span className="text-primary">✓</span>
              <span>{perk.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-base-content/60 text-xs">{footer}</p>
      </div>
    </div>
  );
}
