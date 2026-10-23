"use client";

import { RichText } from "@/components/storyblok-richtext";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Need a scholarship for your camp investment?";
const DEFAULT_BODY =
  '<p>Can\'t cover the Base Camp investment ($995)? Email us at: <a href="mailto:treasurer@example.org">treasurer@example.org</a> Maybe we can help! Scholarships are limited and given on a first come, first served, basis!</p>';

export function PayDuesFinancialAssistance({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const bodyHtml = blokRichText(blok, "body", DEFAULT_BODY, { trusted: true });

  return (
    <div className="rounded-lg border border-info/30 bg-info/10 p-4">
      <h3 className="font-semibold text-base-content">{title}</h3>
      <RichText html={bodyHtml} className="mt-1 text-base-content/80 text-sm [&_a]:text-info" />
    </div>
  );
}
