"use client";

import type { PayDuesBlok } from "@/lib/sanity/pay-dues";

const DEFAULT_TITLE = "Pay Camp Dues";
const DEFAULT_SUBTITLE = "Complete your payment to secure your spot at camp.";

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
