"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { RichText } from "@/components/storyblok-richtext";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Have an RV?";
const DEFAULT_BODY =
  'RV placement fees are now paid separately. <a href="/member/pay-rv-fees">Pay your RV placement fee &rarr;</a>';

export function PayDuesRv({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const bodyHtml = blokRichText(blok, "body", DEFAULT_BODY);

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="rounded-lg border border-base-300 bg-base-200/50 p-4">
      <h3 className="font-semibold">{title}</h3>
      <RichText html={bodyHtml} className="mt-1 text-base-content/60 text-sm" />
    </div>
  );
}
