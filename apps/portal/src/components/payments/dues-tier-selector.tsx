"use client";

import { useState } from "react";

import { Check } from "lucide-react";

import { type DuesTier, type DuesTierInfo, formatCurrency } from "@/lib/content";

interface DuesTierSelectorProps {
  selectedTier: DuesTier | null;
  onSelect: (tier: DuesTier) => void;
  disabled?: boolean;
  /** Configurable tiers from DB (fee_tiers). Callers must render an empty state when this is empty. */
  tiers?: DuesTierInfo[];
  /** Tier id → blocking reasons. Tiers in this map render disabled with the
   *  listed reasons; tiers not in the map are eligible. */
  blockedTiers?: Record<string, { reasons: string[] }>;
}

export function DuesTierSelector({ selectedTier, onSelect, disabled, tiers, blockedTiers }: DuesTierSelectorProps) {
  const list = tiers ?? [];
  if (list.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((tier) => {
          const isSelected = selectedTier === tier.id;
          const block = blockedTiers?.[tier.id];
          const isBlocked = Boolean(block);
          const isTierDisabled = disabled || isBlocked;
          const reasons = block?.reasons ?? [];

          const reasonsId = `tier-${tier.id}-reasons`;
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
              aria-disabled={isTierDisabled}
              aria-describedby={isBlocked && reasons.length > 0 ? reasonsId : undefined}
              title={isBlocked ? reasons.join(" • ") : undefined}
              className={`relative rounded-lg border-2 p-4 text-left transition-all ${
                isSelected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-base-300 hover:border-base-content/30 hover:bg-base-100"
              } ${isTierDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
            >
              {isSelected && (
                <div className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-content">
                  <Check className="h-4 w-4" />
                </div>
              )}

              <div className="mb-2 flex items-baseline justify-between">
                <span className="font-semibold text-lg">{tier.name}</span>
                <span className="font-bold text-primary text-xl">{formatCurrency(tier.amount)}</span>
              </div>

              <p className="text-base-content/60 text-sm">{tier.guideline}</p>
              <p className="mt-2 text-base-content/80 text-xs">{tier.description}</p>

              {isBlocked && reasons.length > 0 && (
                <ul id={reasonsId} role="note" className="mt-3 space-y-1 text-base-content/70 text-xs">
                  {reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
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
  tiers?: DuesTierInfo[];
  blockedTiers?: Record<string, { reasons: string[] }>;
}

export function DuesTierSelectorWithState({
  initialTier = null,
  onTierChange,
  disabled,
  tiers,
  blockedTiers,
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
      tiers={tiers}
      blockedTiers={blockedTiers}
    />
  );
}
