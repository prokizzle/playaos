"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { RichText } from "@/components/storyblok-richtext";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Paying for Your Partner?";
const DEFAULT_BODY =
  "Select 2 tickets in the checkout form below. Givebutter will show contact info for both Ticket #1 and Ticket #2 — make sure your partner's email matches the one they use in the portal so their dues are marked as paid.";

export function PayDuesPartner({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const bodyHtml = blokRichText(blok, "body", DEFAULT_BODY);

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="rounded-lg border border-base-300 bg-base-200/50 p-4">
      <h3 className="font-semibold">{title}</h3>
      <RichText html={bodyHtml} className="mt-1 text-base-content/60 text-sm" />
    </div>
  );
}
