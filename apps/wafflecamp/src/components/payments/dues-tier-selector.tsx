"use client";

import { useState } from "react";

import { Check, Info } from "lucide-react";

import { DUES_INFO, DUES_TIERS, type DuesTier, formatCurrency } from "@/lib/content";
import type { TierLabelsOverride } from "@/lib/storyblok/pay-dues";
import { cn } from "@/lib/utils";

interface DuesTierSelectorProps {
  selectedTier: DuesTier | null;
  onSelect: (tier: DuesTier) => void;
  disabled?: boolean;
  minTier?: DuesTier | null;
  minTierReason?: string;
  /** Optional overrides from Storyblok: title (name), subtitle (guideline), body (description) per tier */
  tierLabels?: TierLabelsOverride;
}

export function DuesTierSelector({
  selectedTier,
  onSelect,
  disabled,
  minTier,
  minTierReason,
  tierLabels,
}: DuesTierSelectorProps) {
  const minTierIndex = minTier ? DUES_TIERS.findIndex((t) => t.id === minTier) : -1;

  return (
    <div className="space-y-3">
      {minTier && minTierReason && (
        <div className="flex gap-2 rounded-lg border border-info/30 bg-info/10 p-3 text-base-content text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{minTierReason}</span>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {DUES_TIERS.map((tier, index) => {
          const labels = tierLabels?.[tier.id];
          const title = labels?.title?.trim() || tier.name;
          const subtitle = labels?.subtitle?.trim() || tier.guideline;
          const body = labels?.body?.trim() || tier.description;
          const isSelected = selectedTier === tier.id;
          const isMostPopular = tier.id === "standard";
          const isTierDisabled = disabled || (minTierIndex >= 0 && index < minTierIndex);
          const perDay = Math.round(tier.amount / DUES_INFO.campDurationDays);
          const taxDeductibleAmount = tier.amount > DUES_INFO.minAmount ? tier.amount - DUES_INFO.minAmount : null;

          return (
            <button
              key={tier.id}
              type="button"
              onClick={() => {
                if (!isTierDisabled) {
                  onSelect(tier.id);
                }
              }}
              disabled={isTierDisabled}
              className={cn(
                "relative rounded-lg border-2 p-4 text-left transition-all",
                isMostPopular && "mt-3",
                isSelected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-base-300 hover:border-base-content/30 hover:bg-base-100",
                isTierDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
              )}
            >
              {isSelected && (
                <div className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-content">
                  <Check className="h-4 w-4" />
                </div>
              )}
              {isMostPopular && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-primary px-3 py-0.5 font-semibold text-primary-content text-xs">
                  Most Popular
                </div>
              )}

              <div className="mb-2 flex items-baseline justify-between">
                <span className="font-semibold text-lg">{title}</span>
                <span className="font-bold text-primary text-xl">{formatCurrency(tier.amount)}</span>
              </div>
              <p className="text-base-content/80 text-xs">
                ≈ {formatCurrency(perDay)}/day · {DUES_INFO.campDurationDays} days on playa
              </p>
              {taxDeductibleAmount !== null && (
                <p className="mt-0.5 font-medium text-base-content/70 text-xs">
                  {formatCurrency(taxDeductibleAmount)} tax-deductible
                </p>
              )}

              <p className="text-base-content/60 text-sm">{subtitle}</p>
              <p className="mt-2 text-base-content/80 text-xs">{body}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface DuesTierSelectorWithStateProps {
  initialTier?: DuesTier | null;
  onTierChange?: (tier: DuesTier) => void;
  disabled?: boolean;
  minTier?: DuesTier | null;
  minTierReason?: string;
  tierLabels?: TierLabelsOverride;
}

export function DuesTierSelectorWithState({
  initialTier = null,
  onTierChange,
  disabled,
  minTier,
  minTierReason,
  tierLabels,
}: DuesTierSelectorWithStateProps) {
  const [selectedTier, setSelectedTier] = useState<DuesTier | null>(initialTier);

  const handleSelect = (tier: DuesTier) => {
    setSelectedTier(tier);
    onTierChange?.(tier);
  };

  return (
    <DuesTierSelector
      selectedTier={selectedTier}
      onSelect={handleSelect}
      disabled={disabled}
      minTier={minTier}
      minTierReason={minTierReason}
      tierLabels={tierLabels}
    />
  );
}
