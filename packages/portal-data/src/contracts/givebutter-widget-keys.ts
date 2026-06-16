/**
 * Givebutter Widget Keys
 *
 * Tier-key vocabulary per widget category, plus the helpers that map a
 * member's selection (dues tier / RV amperage) onto the widget tier key used
 * for resolution.
 *
 * Widget Categories:
 *   - dues: One widget per dues tier (base, standard, supporter, patron) + "default" fallback
 *   - rv_addon: One widget per RV amperage (30, 50) + "all" fallback
 *   - donation: A single extra-donation widget ("default" key)
 */

import { requires } from "./index";

/** Valid widget categories */
export const WIDGET_CATEGORIES = ["dues", "rv_addon", "donation"] as const;
export type WidgetCategory = (typeof WIDGET_CATEGORIES)[number];

/** Valid tier keys per category */
export const DUES_TIER_KEYS = ["base", "standard", "supporter", "patron", "default"] as const;
export type DuesTierKey = (typeof DUES_TIER_KEYS)[number];

export const RV_ADDON_TIER_KEYS = ["30", "50", "all"] as const;
export type RvAddonTierKey = (typeof RV_ADDON_TIER_KEYS)[number];

export const DONATION_TIER_KEYS = ["default"] as const;
export type DonationTierKey = (typeof DONATION_TIER_KEYS)[number];

/** Union of all valid tier keys */
export type WidgetTierKey = DuesTierKey | RvAddonTierKey | DonationTierKey;

/** Fallback key per category */
export const FALLBACK_TIER_KEYS: Record<WidgetCategory, string> = {
  dues: "default",
  rv_addon: "all",
  donation: "default",
};

/** Legacy fallback widget ID — no longer used as a runtime fallback; resolution returns null when unconfigured */
export const DEFAULT_WIDGET_ID = "pd5yyj";

/** Map of valid tier keys by category */
export const VALID_TIER_KEYS: Record<WidgetCategory, readonly string[]> = {
  dues: DUES_TIER_KEYS,
  rv_addon: RV_ADDON_TIER_KEYS,
  donation: DONATION_TIER_KEYS,
};

/**
 * Assert that a widget category is valid.
 */
export function assertValidWidgetCategory(category: string): asserts category is WidgetCategory {
  requires(
    WIDGET_CATEGORIES.includes(category as WidgetCategory),
    `Invalid widget category: ${category}. Valid categories: [${WIDGET_CATEGORIES.join(", ")}]`,
  );
}

/**
 * Assert that a tier key is valid for the given category.
 */
export function assertValidTierKey(category: WidgetCategory, tierKey: string): void {
  const validKeys = VALID_TIER_KEYS[category];
  requires(
    validKeys.includes(tierKey),
    `Invalid tier key "${tierKey}" for category "${category}". Valid keys: [${validKeys.join(", ")}]`,
  );
}

/**
 * Get the tier key for a dues tier selection.
 * Maps from the DuesTier type used in profiles to the widget tier key.
 */
export function getDuesTierKey(selectedTier: string | null): string {
  if (!selectedTier) return "default";
  const valid = DUES_TIER_KEYS.includes(selectedTier as DuesTierKey);
  return valid ? selectedTier : "default";
}

/**
 * Get the tier key for an RV amperage selection.
 * Maps from numeric amperage to the widget tier key.
 */
export function getRvAddonTierKey(amperage: number | null): string {
  if (amperage === 30) return "30";
  if (amperage === 50) return "50";
  return "all";
}
