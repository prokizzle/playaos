"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { GivebutterCheckoutModal } from "@/components/payments/givebutter-checkout-modal";
import { RichText } from "@/components/storyblok-richtext";
import { DUES_TIERS, type DuesTier, type DuesTierInfo } from "@/lib/content";
import { getDuesTierKey, resolveWidgetId } from "@/lib/contracts";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

import type { PayDuesBlocksAppData } from "./pay-dues-blocks-data";

const DEFAULTS = {
  complete_payment_title: "Complete Payment",
  nonprofit_note: "",
  button_label: "",
};

interface PayDuesCompletePaymentProps {
  blok: PayDuesBlok;
  appData: PayDuesBlocksAppData;
  selectedTier: DuesTier | null;
  /** Tier info with Storyblok name override already applied. */
  selectedTierInfo?: DuesTierInfo | null;
}

export function PayDuesCompletePayment({ blok, appData, selectedTier, selectedTierInfo }: PayDuesCompletePaymentProps) {
  const completePaymentTitle =
    (blok.complete_payment_title as string | undefined)?.trim() || DEFAULTS.complete_payment_title;
  const nonprofitNoteHtml = blokRichText(blok, "nonprofit_note", DEFAULTS.nonprofit_note);
  const buttonLabel = (blok.button_label as string | undefined)?.trim() || DEFAULTS.button_label || undefined;

  const tierKey = getDuesTierKey(selectedTier as string | null);
  const widgetId = resolveWidgetId(appData.widgets, "dues", tierKey);
  const tierInfo = selectedTierInfo ?? (selectedTier ? (DUES_TIERS.find((t) => t.id === selectedTier) ?? null) : null);

  return (
    <div {...storyblokEditable(blok as SbBlokData)}>
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">{completePaymentTitle}</h2>
          <RichText html={nonprofitNoteHtml} className="mb-4 text-base-content/60 text-sm" />
          <GivebutterCheckoutModal widgetId={widgetId} selectedTier={tierInfo} buttonLabel={buttonLabel} />
        </div>
      </div>
    </div>
  );
}
