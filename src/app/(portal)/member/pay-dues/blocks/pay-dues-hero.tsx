"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";

const DEFAULT_TITLE = "Pay Camp Dues";
const DEFAULT_SUBTITLE = "Complete your payment to secure your spot at Waffles & House.";

export function PayDuesHero({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const subtitle = (blok.subtitle as string | undefined)?.trim() || DEFAULT_SUBTITLE;

  return (
    <div {...storyblokEditable(blok as SbBlokData)}>
      <h1 className="font-bold text-3xl">{title}</h1>
      <p className="text-base-content/60">{subtitle}</p>
    </div>
  );
}
