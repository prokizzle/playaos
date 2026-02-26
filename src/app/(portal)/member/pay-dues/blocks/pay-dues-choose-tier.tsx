"use client";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";

import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { RichText } from "@/components/storyblok-richtext";
import type { DuesTier } from "@/lib/content";
import { getTierLabelsFromBlok, type PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

import type { PayDuesBlocksAppData } from "./pay-dues-blocks-data";

const DEFAULTS = {
  choose_tier_title: "Choose Your Tier",
  choose_tier_intro:
    "Dues are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.",
  min_tier_reason: "Your transport mode (air travel) requires a minimum Supporter tier.",
};

interface PayDuesChooseTierProps {
  blok: PayDuesBlok;
  appData: PayDuesBlocksAppData;
  selectedTier: DuesTier | null;
  onTierChange: (tier: DuesTier) => void;
  isPending: boolean;
}

export function PayDuesChooseTier({ blok, appData, selectedTier, onTierChange, isPending }: PayDuesChooseTierProps) {
  const chooseTierTitle = (blok.choose_tier_title as string | undefined)?.trim() || DEFAULTS.choose_tier_title;
  const chooseTierIntroHtml = blokRichText(blok, "choose_tier_intro", DEFAULTS.choose_tier_intro);
  const minTierReason = (blok.min_tier_reason as string | undefined)?.trim() || DEFAULTS.min_tier_reason;
  const tierLabels = getTierLabelsFromBlok(blok);

  return (
    <div {...storyblokEditable(blok as SbBlokData)}>
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">{chooseTierTitle}</h2>
          <RichText html={chooseTierIntroHtml} className="text-base-content/60 text-sm" />
          <div className="relative mt-4">
            <DuesTierSelector
              selectedTier={selectedTier}
              onSelect={onTierChange}
              disabled={isPending}
              minTier={appData.minTier}
              minTierReason={minTierReason}
              tierLabels={Object.keys(tierLabels).length > 0 ? tierLabels : undefined}
            />
            {isPending && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-base-100/50">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
