"use client";

import { useMemo, useState, useTransition } from "react";

import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { RichText } from "@/components/storyblok-richtext";
import type { DuesTier } from "@/lib/content";
import { getDuesTierKey, resolveWidgetId, type WidgetConfig } from "@/lib/contracts";
import type { TierLabelsOverride } from "@/lib/storyblok/pay-dues";

import { saveDuesTier } from "./actions";

interface PayDuesClientProps {
  userId: string;
  initialTier: DuesTier | null;
  widgets: WidgetConfig[];
  minTier?: DuesTier | null;
  minTierReason?: string;
  nonprofitNoteHtml: string;
  chooseTierTitle?: string;
  chooseTierIntroHtml?: string;
  completePaymentTitle?: string;
  /** Optional tier title/subtitle/body overrides from Storyblok */
  tierLabels?: TierLabelsOverride;
}

export function PayDuesClient({
  userId,
  initialTier,
  widgets,
  minTier,
  minTierReason,
  nonprofitNoteHtml,
  chooseTierTitle = "Choose Your Tier",
  chooseTierIntroHtml = "<p>Dues are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.</p>",
  completePaymentTitle = "Complete Payment",
  tierLabels,
}: PayDuesClientProps) {
  const [selectedTier, setSelectedTier] = useState<DuesTier | null>(initialTier);
  const [isPending, startTransition] = useTransition();

  const widgetId = useMemo(() => {
    const tierKey = getDuesTierKey(selectedTier);
    return resolveWidgetId(widgets, "dues", tierKey);
  }, [selectedTier, widgets]);

  const handleSelect = (tier: DuesTier) => {
    setSelectedTier(tier);
    startTransition(async () => {
      await saveDuesTier(userId, tier);
    });
  };

  return (
    <>
      {/* Tier Selector */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">{chooseTierTitle}</h2>
          <RichText html={chooseTierIntroHtml} className="text-base-content/60 text-sm" />
          <div className="relative mt-4">
            <DuesTierSelector
              selectedTier={selectedTier}
              onSelect={handleSelect}
              disabled={isPending}
              minTier={minTier}
              minTierReason={minTierReason}
              tierLabels={tierLabels}
            />
            {isPending && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-base-100/50">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Payment Widget — keyed by widgetId so it only remounts when the resolved ID changes */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">{completePaymentTitle}</h2>
          <RichText html={nonprofitNoteHtml} className="mb-4 text-base-content/60 text-sm" />
          <GivebutterWidget key={widgetId} widgetId={widgetId} />
        </div>
      </div>
    </>
  );
}
