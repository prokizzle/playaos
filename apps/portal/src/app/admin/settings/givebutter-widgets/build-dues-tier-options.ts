import { getDuesTierKey } from "@playa-os/portal-data/contracts";

import type { DuesTierInfo } from "@/lib/content";
import { formatCurrency } from "@/lib/content";

export interface TierOption {
  key: string;
  label: string;
}

/**
 * Build the dues-category widget tier options from the camp's configured dues tiers.
 *
 * Each option's `key` is the widget tier key the upsert action and runtime resolution
 * expect (derived via `getDuesTierKey`, the same mapping members use), and its `label`
 * is the real tier name + amount from the DB. A trailing `default` (fallback) option is
 * always appended so admins can configure a catch-all widget.
 *
 * Returns an empty array when no dues tiers are configured — callers render a zero state.
 */
export function buildDuesTierOptions(tiers: DuesTierInfo[]): TierOption[] {
  if (tiers.length === 0) return [];

  const options: TierOption[] = [];
  const seen = new Set<string>();

  for (const tier of tiers) {
    const key = getDuesTierKey(tier.id);
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ key, label: `${tier.name} (${formatCurrency(tier.amount)})` });
  }

  if (!seen.has("default")) {
    options.push({ key: "default", label: "Default (fallback)" });
  }

  return options;
}
