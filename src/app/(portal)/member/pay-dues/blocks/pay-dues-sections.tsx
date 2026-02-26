"use client";

import { getTierLabelsFromBlok, PAY_DUES_BLOCK_NAMES, type PayDuesBlok } from "@/lib/sanity/pay-dues";

import { usePayDuesTier } from "../pay-dues-tier-store";
import type { PayDuesBlocksAppData } from "./pay-dues-blocks-data";
import { PayDuesCheckoutHelp } from "./pay-dues-checkout-help";
import { PayDuesChooseTier } from "./pay-dues-choose-tier";
import { PayDuesCompletePayment } from "./pay-dues-complete-payment";
import { PayDuesDuesCover } from "./pay-dues-dues-cover";
import { PayDuesFinancialAssistance } from "./pay-dues-financial-assistance";
import { PayDuesHero } from "./pay-dues-hero";
import { PayDuesPaidMessage } from "./pay-dues-paid-message";
import { PayDuesPartner } from "./pay-dues-partner";
import { PayDuesRv } from "./pay-dues-rv";
import { PayDuesScholarshipBanner } from "./pay-dues-scholarship-banner";
import { PayDuesTierSection } from "./pay-dues-tier-section";

/** Maps wizard step index to block component names shown in that step. */
export const STEP_BLOCKS: Record<number, string[]> = {
  0: [PAY_DUES_BLOCK_NAMES.hero, PAY_DUES_BLOCK_NAMES.scholarship_banner, PAY_DUES_BLOCK_NAMES.dues_cover],
  1: [PAY_DUES_BLOCK_NAMES.choose_tier, PAY_DUES_BLOCK_NAMES.financial_assistance],
  2: [
    PAY_DUES_BLOCK_NAMES.checkout_help,
    PAY_DUES_BLOCK_NAMES.complete_payment,
    PAY_DUES_BLOCK_NAMES.rv,
    PAY_DUES_BLOCK_NAMES.partner,
  ],
};

/** Blocks shown for already-paid members (no wizard). */
export const PAID_BLOCKS: string[] = [
  PAY_DUES_BLOCK_NAMES.paid_message,
  PAY_DUES_BLOCK_NAMES.partner,
  PAY_DUES_BLOCK_NAMES.rv,
];

interface PayDuesSectionsProps {
  sections: PayDuesBlok[];
  appData: PayDuesBlocksAppData;
  /** When set, only blocks matching the given step are rendered. */
  step?: number;
}

export function PayDuesSections({ sections, appData, step }: PayDuesSectionsProps) {
  const { selectedTier, onTierChange, isPending } = usePayDuesTier();
  const chooseTierBlok = sections.find((blok) => blok.component === PAY_DUES_BLOCK_NAMES.choose_tier);
  const tierLabels = chooseTierBlok ? getTierLabelsFromBlok(chooseTierBlok) : {};
  const baseTierInfo = selectedTier ? (appData.tiers.find((tier) => tier.id === selectedTier) ?? null) : null;
  // Override tier name with Storyblok label if available
  const labelKey = selectedTier as keyof typeof tierLabels;
  const selectedTierInfo =
    baseTierInfo && selectedTier && tierLabels[labelKey]?.title
      ? { ...baseTierInfo, name: tierLabels[labelKey].title as string }
      : baseTierInfo;

  const allowedBlocks = step !== undefined ? STEP_BLOCKS[step] : undefined;
  const filtered = allowedBlocks ? sections.filter((blok) => allowedBlocks.includes(blok.component)) : sections;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {filtered.map((blok) => {
        switch (blok.component) {
          case PAY_DUES_BLOCK_NAMES.hero:
            return <PayDuesHero key={blok._uid} blok={blok} />;
          case PAY_DUES_BLOCK_NAMES.scholarship_banner:
            return appData.scholarship ? (
              <PayDuesScholarshipBanner key={blok._uid} blok={blok} scholarship={appData.scholarship} />
            ) : null;
          case PAY_DUES_BLOCK_NAMES.dues_cover:
            return <PayDuesDuesCover key={blok._uid} blok={blok} />;
          case PAY_DUES_BLOCK_NAMES.paid_message:
            return appData.hasPaidBaseDues ? (
              <PayDuesPaidMessage key={blok._uid} blok={blok} selectedTier={appData.selectedTier} />
            ) : null;
          case PAY_DUES_BLOCK_NAMES.tier_section:
            return !appData.hasPaidBaseDues ? (
              <PayDuesTierSection key={blok._uid} blok={blok} appData={appData} />
            ) : null;
          case PAY_DUES_BLOCK_NAMES.choose_tier:
            return !appData.hasPaidBaseDues ? (
              <PayDuesChooseTier
                key={blok._uid}
                blok={blok}
                appData={appData}
                selectedTier={selectedTier}
                onTierChange={onTierChange}
                isPending={isPending}
              />
            ) : null;
          case PAY_DUES_BLOCK_NAMES.complete_payment:
            return !appData.hasPaidBaseDues ? (
              <PayDuesCompletePayment
                key={blok._uid}
                blok={blok}
                appData={appData}
                selectedTier={selectedTier}
                selectedTierInfo={selectedTierInfo}
              />
            ) : null;
          case PAY_DUES_BLOCK_NAMES.financial_assistance:
            return !appData.scholarship ? <PayDuesFinancialAssistance key={blok._uid} blok={blok} /> : null;
          case PAY_DUES_BLOCK_NAMES.rv:
            return appData.hasRV ? <PayDuesRv key={blok._uid} blok={blok} /> : null;
          case PAY_DUES_BLOCK_NAMES.partner:
            return <PayDuesPartner key={blok._uid} blok={blok} />;
          case PAY_DUES_BLOCK_NAMES.checkout_help:
            return (
              <PayDuesCheckoutHelp
                key={blok._uid}
                blok={blok}
                selectedTier={selectedTierInfo}
                scholarship={appData.scholarship}
              />
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
