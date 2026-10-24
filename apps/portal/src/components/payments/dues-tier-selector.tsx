"use client";

import { useState } from "react";

import { MemberDuesTierSelector } from "@playaos/ui-kit/payments";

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
  return (
    <MemberDuesTierSelector
      selectedTier={selectedTier}
      onSelect={onSelect}
      disabled={disabled}
      formatAmount={formatCurrency}
      tiers={(tiers ?? []).map((tier) => ({
        ...tier,
        disabled: Boolean(blockedTiers?.[tier.id]),
        disabledReasons: blockedTiers?.[tier.id]?.reasons,
      }))}
    />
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
