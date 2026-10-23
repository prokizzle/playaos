"use client";

import { RichText } from "@/components/storyblok-richtext";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Paying camp investment for multiple people?";
const DEFAULT_BODY =
  'Simply increase the number of "tickets" or payments you want to make in the "Complete Payment" box below. Then, when making your payment, please fill out the info for the person whose camp investment you\'re paying for, in addition to your own! Your payment on their behalf will be reflected in their W&H camper portal!';

export function PayDuesPartner({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const bodyHtml = blokRichText(blok, "body", DEFAULT_BODY);

  return (
    <div className="rounded-lg border border-base-300 bg-base-200/50 p-4">
      <h3 className="font-semibold">{title}</h3>
      <RichText html={bodyHtml} className="mt-1 text-base-content/60 text-sm" />
    </div>
  );
}
