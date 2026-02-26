"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { RichText } from "@/components/storyblok-richtext";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Need Financial Assistance?";
const DEFAULT_BODY =
  'If the minimum amount is out of reach for you this year, we have a limited number of scholarships available. Please don\'t hesitate to reach out to <a href="mailto:treasurer@example.org">treasurer@example.org</a>.';

export function PayDuesFinancialAssistance({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const bodyHtml = blokRichText(blok, "body", DEFAULT_BODY);

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="rounded-lg border border-info/30 bg-info/10 p-4">
      <h3 className="font-semibold text-base-content">{title}</h3>
      <RichText html={bodyHtml} className="mt-1 text-base-content/80 text-sm [&_a]:text-info" />
    </div>
  );
}
