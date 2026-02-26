"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { CopyPromoCodeButton } from "@/components/payments/copy-promo-code-button";
import { RichText } from "@/components/storyblok-richtext";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Scholarship Applied!";
// {{amount}} is replaced by the app with the scholarship amount
const DEFAULT_BODY = "You have a $" + "{{amount}}" + " scholarship. Use the promo code below at checkout.";

interface PayDuesScholarshipBannerProps {
  blok: PayDuesBlok;
  scholarship: { discount_amount: number; promo_code: string };
}

export function PayDuesScholarshipBanner({ blok, scholarship }: PayDuesScholarshipBannerProps) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const rawBodyHtml = blokRichText(blok, "body", DEFAULT_BODY);
  const bodyHtml = rawBodyHtml.replace(/\{\{amount\}\}/g, Number(scholarship.discount_amount).toFixed(0));

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="alert alert-success">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 w-6 shrink-0 stroke-current"
        fill="none"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
      <div className="flex-1">
        <h3 className="font-bold">{title}</h3>
        <RichText html={bodyHtml} className="text-sm" />
        <div className="mt-2 flex items-center gap-2">
          <code className="rounded bg-success-content/10 px-3 py-1 font-bold font-mono text-success-content">
            {scholarship.promo_code}
          </code>
          <CopyPromoCodeButton code={scholarship.promo_code} />
        </div>
      </div>
    </div>
  );
}
