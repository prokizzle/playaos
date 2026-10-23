"use client";

import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";

const DEFAULT_TITLE = "Pay your camp investment";
const DEFAULT_SUBTITLE = "Secure your spot in camp! Pay MEOW!";

export function PayDuesHero({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const subtitle = (blok.subtitle as string | undefined)?.trim() || DEFAULT_SUBTITLE;

  return (
    <div>
      <h1 className="font-bold text-3xl">{title}</h1>
      <p className="text-base-content/60">{subtitle}</p>
    </div>
  );
}
