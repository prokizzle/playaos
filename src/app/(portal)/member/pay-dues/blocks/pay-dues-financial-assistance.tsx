"use client";

import { RichText } from "@/components/richtext-html";
import { getCampBranding } from "@/config/camp";
import type { PayDuesBlok } from "@/lib/sanity/pay-dues";
import { blokRichText } from "@/lib/sanity/richtext";

const DEFAULT_TITLE = "Need Financial Assistance?";

function getDefaultBody(): string {
  const camp = getCampBranding();
  const budgetEmail = camp.budgetEmail || camp.contactEmail;
  return `If the minimum amount is out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out to <a href="mailto:${budgetEmail}">${budgetEmail}</a>.`;
}

export function PayDuesFinancialAssistance({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const bodyHtml = blokRichText(blok, "body", getDefaultBody());

  return (
    <div className="rounded-lg border border-info/30 bg-info/10 p-4">
      <h3 className="font-semibold text-base-content">{title}</h3>
      <RichText html={bodyHtml} className="mt-1 text-base-content/80 text-sm [&_a]:text-info" />
    </div>
  );
}
