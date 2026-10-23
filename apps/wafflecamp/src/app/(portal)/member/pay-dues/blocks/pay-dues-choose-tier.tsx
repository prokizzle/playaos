"use client";

import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { RichText } from "@/components/storyblok-richtext";
import type { DuesTier } from "@/lib/content";
import { getTierLabelsFromBlok, type PayDuesBlok, type TierLabelsOverride } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

import type { PayDuesBlocksAppData } from "./pay-dues-blocks-data";

const DEFAULTS = {
  choose_tier_title: "Step 1: What camp investment is right for you?",
  choose_tier_intro:
    "<p>Please honestly reflect on how you adventure in the default world. What kind of travel and/or accommodations do you usually utilize?</p><p>Do you fall somewhere between tiers? We accept donations to help you bump up closer to what you can actually afford to offer!</p><p>DONATION INFO: Waffles &amp; House is a 501(c)(3) organization, so any amount paid above the Base Camp investment ($995) is considered a tax-deductible donation. Please email treasurer@example.org to request documentation.</p>",
  min_tier_reason: "Your transport mode (air travel) requires a minimum Supporter tier.",
};

const DEFAULT_TIER_LABELS: TierLabelsOverride = {
  base: {
    title: "The Classic Golden Waffle",
    subtitle: "(W&H's Base Camp investment)",
    body: "When you travel, do you fly Coach? Do you stay at places like the Days Inn, Travel Lodge, or Super 8?",
  },
  standard: {
    title: "The Whipped Cream Dream",
    subtitle: "(W&H's Base Camp investment + a sweet donation towards our Scholarship Fund)",
    body: "Do you occasionally fly Premium Economy? Are you having an RV/Trailer delivered on playa? Do you stay at places like the Courtyard, Hampton, or Fairfield Inn?",
  },
  supporter: {
    title: "The Smothered and Covered",
    subtitle: "(W&H Base Camp investment + a donation dripping in generosity towards our Scholarship Fund)",
    body: "Do you fly Business Class? Are you flying into the airport on Playa? Having your RV delivered to Playa? Do you stay at places like the W, Hilton, Hyatt, or Marriott?",
  },
  patron: {
    title: "The ALL-STAR Special",
    subtitle: "(W&H's Base Camp investment + an ALL-STAR sized donation towards our Scholarship Fund)",
    body: "Do you fly First Class or Private? Do you stay at places like the Four Seasons, Ritz, Waldorf, or Mandarin?",
  },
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
  const chooseTierIntroHtml = blokRichText(blok, "choose_tier_intro", DEFAULTS.choose_tier_intro, { trusted: true });
  const minTierReason =
    (blok.min_tier_reason as string | undefined)?.trim() || appData.minTierReason || DEFAULTS.min_tier_reason;
  const tierLabels = getTierLabelsFromBlok(blok);

  return (
    <div>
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
              tierLabels={Object.keys(tierLabels).length > 0 ? tierLabels : DEFAULT_TIER_LABELS}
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
