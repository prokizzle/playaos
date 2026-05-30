"use client";

import { useMemo, useState, useTransition } from "react";

import { getDuesTierKey, resolveWidgetId, type WidgetConfig } from "@playa-os/portal-data/contracts";

import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { RichText } from "@/components/richtext-html";
import type { DuesTier, DuesTierInfo } from "@/lib/content";

import { saveDuesTier } from "./actions";

interface PayDuesClientProps {
  initialTier: DuesTier | null;
  widgets: WidgetConfig[];
  tiers: DuesTierInfo[];
  minTier?: DuesTier | null;
  minTierReason?: string;
  nonprofitNoteHtml: string;
  chooseTierTitle?: string;
  chooseTierIntroHtml?: string;
  completePaymentTitle?: string;
}

export function PayDuesClient({
  initialTier,
  widgets,
  tiers,
  minTier,
  minTierReason,
  nonprofitNoteHtml,
  chooseTierTitle = "Choose Your Tier",
  chooseTierIntroHtml = "<p>Dues are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.</p>",
  completePaymentTitle = "Complete Payment",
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
      await saveDuesTier(tier);
    });
  };

  return (
    <>
      {/* Tier Selector */}
      <div className="card bg-base-100 shadow-sm">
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
              tiers={tiers}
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
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">{completePaymentTitle}</h2>
          <RichText html={nonprofitNoteHtml} className="mb-4 text-base-content/60 text-sm" />
          <GivebutterWidget key={widgetId} widgetId={widgetId} />
        </div>
      </div>
    </>
  );
}
