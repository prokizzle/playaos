"use client";

import { getTierLabelsFromBlok, type PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

import { saveDuesTier } from "../actions";
import { PayDuesClient } from "../pay-dues-client";
import type { PayDuesBlocksAppData } from "./pay-dues-blocks-data";

const DEFAULTS = {
  choose_tier_title: "Choose Your Tier",
  choose_tier_intro:
    "Tiers are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.",
  complete_payment_title: "Complete Payment",
  nonprofit_note: "",
  min_tier_reason: "Your transport mode (air travel) requires a minimum Supporter tier.",
};

interface PayDuesTierSectionProps {
  blok: PayDuesBlok;
  appData: PayDuesBlocksAppData;
}

export function PayDuesTierSection({ blok, appData }: PayDuesTierSectionProps) {
  const chooseTierTitle = (blok.choose_tier_title as string | undefined)?.trim() || DEFAULTS.choose_tier_title;
  const chooseTierIntroHtml = blokRichText(blok, "choose_tier_intro", DEFAULTS.choose_tier_intro);
  const completePaymentTitle =
    (blok.complete_payment_title as string | undefined)?.trim() || DEFAULTS.complete_payment_title;
  const nonprofitNoteHtml = blokRichText(blok, "nonprofit_note", DEFAULTS.nonprofit_note);
  const minTierReason = (blok.min_tier_reason as string | undefined)?.trim() || DEFAULTS.min_tier_reason;
  const tierLabels = getTierLabelsFromBlok(blok);

  return (
    <div>
      <PayDuesClient
        initialTier={appData.initialTier}
        widgets={appData.widgets}
        minTier={appData.minTier}
        minTierReason={minTierReason}
        nonprofitNoteHtml={nonprofitNoteHtml}
        chooseTierTitle={chooseTierTitle}
        chooseTierIntroHtml={chooseTierIntroHtml}
        completePaymentTitle={completePaymentTitle}
        tierLabels={Object.keys(tierLabels).length > 0 ? tierLabels : undefined}
        actions={{ saveDuesTier }}
        backend={appData.backend}
      />
    </div>
  );
}
