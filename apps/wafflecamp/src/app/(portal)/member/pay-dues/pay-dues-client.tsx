"use client";

import { useMemo, useState, useTransition } from "react";

import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { RichText } from "@/components/storyblok-richtext";
import type { DuesTier } from "@/lib/content";
import { getDuesTierKey, resolveWidgetId, type WidgetConfig } from "@/lib/contracts";
import type { Result } from "@/lib/errors/result";
import type { PlayaosBackend } from "@/lib/playaos/flag";
import type { TierLabelsOverride } from "@/lib/storyblok/pay-dues";

export interface PayDuesClientActions {
  saveDuesTier: (tier: DuesTier) => Promise<Result<void>>;
}

interface PayDuesClientProps {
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
  actions: PayDuesClientActions;
  /** Server-resolved `globalBackend()`, forwarded to {@link GivebutterWidget}. */
  backend: PlayaosBackend;
}

export function PayDuesClient({
  initialTier,
  widgets,
  minTier,
  minTierReason,
  nonprofitNoteHtml,
  chooseTierTitle = "Choose Your Tier",
  chooseTierIntroHtml = "<p>Tiers are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.</p>",
  completePaymentTitle = "Complete Payment",
  tierLabels,
  actions,
  backend,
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
      await actions.saveDuesTier(tier);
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

      {/* Payment Widget — only shown after the user explicitly selects a tier */}
      {selectedTier ? (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">{completePaymentTitle}</h2>
            <RichText html={nonprofitNoteHtml} className="mb-4 text-base-content/60 text-sm" />
            <GivebutterWidget key={widgetId} widgetId={widgetId} backend={backend} />
          </div>
        </div>
      ) : (
        <div className="card border-2 border-base-300 border-dashed bg-base-200/50">
          <div className="card-body items-center py-12 text-center">
            <p className="font-medium text-base-content/60">Select a tier above to continue to payment</p>
          </div>
        </div>
      )}
    </>
  );
}
