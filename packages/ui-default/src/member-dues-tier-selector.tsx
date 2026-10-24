"use client";

import { type ReactNode, useId } from "react";

import { Check } from "lucide-react";

import { cn } from "./lib/cn.js";

export interface MemberDuesTier {
  id: string;
  name: string;
  amount: number;
  label?: string;
  guideline?: string;
  description?: string;
  /** The host supplies the service's availability decision and its explanation. */
  disabled?: boolean;
  disabledReasons?: readonly string[];
}
export interface MemberDuesTierSelectorProps {
  tiers: readonly MemberDuesTier[];
  selectedTier: string | null;
  onSelect: (id: string) => void;
  disabled?: boolean;
  formatAmount?: (amount: number) => ReactNode;
  className?: string;
}
const dollars = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

export function MemberDuesTierSelector({
  tiers,
  selectedTier,
  onSelect,
  disabled = false,
  formatAmount = dollars,
  className,
}: MemberDuesTierSelectorProps) {
  const prefix = useId();
  if (tiers.length === 0) return null;
  return (
    <div className={cn("space-y-3", className)}>
      <div className="grid gap-3 sm:grid-cols-2">
        {tiers.map((tier, index) => {
          const selected = selectedTier === tier.id;
          const blocked = disabled || tier.disabled === true;
          const reasons = tier.disabledReasons ?? [];
          const reasonsId = `${prefix}-tier-${index}-reasons`;
          return (
            <button
              key={tier.id}
              type="button"
              disabled={blocked}
              aria-disabled={blocked}
              aria-pressed={selected}
              aria-describedby={tier.disabled && reasons.length ? reasonsId : undefined}
              title={tier.disabled && reasons.length ? reasons.join(" • ") : undefined}
              onClick={() => {
                if (!blocked) onSelect(tier.id);
              }}
              className={cn(
                "relative rounded-lg border-2 p-4 text-left transition-all",
                selected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-base-300 hover:border-base-content/30 hover:bg-base-100",
                blocked ? "cursor-not-allowed opacity-50" : "cursor-pointer",
              )}
            >
              {selected && (
                <span className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-content">
                  <Check aria-hidden="true" className="h-4 w-4" />
                </span>
              )}
              <span className="mb-2 flex items-baseline justify-between">
                <span className="font-semibold text-lg">{tier.label ?? tier.name}</span>
                <span className="font-bold text-primary text-xl">{formatAmount(tier.amount)}</span>
              </span>
              {tier.guideline && <span className="block text-base-content/60 text-sm">{tier.guideline}</span>}
              {tier.description && <span className="mt-2 block text-base-content/80 text-xs">{tier.description}</span>}
              {tier.disabled && reasons.length > 0 && (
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
