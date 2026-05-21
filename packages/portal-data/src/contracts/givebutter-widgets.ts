/**
 * Givebutter Widget Contracts
 *
 * Enforces business rules around widget configuration and resolution.
 *
 * Widget Categories:
 *   - dues: One widget per dues tier (base, standard, supporter, patron) + "default" fallback
 *   - rv_addon: One widget per RV amperage (30, 50) + "all" fallback
 *   - donation: A single extra-donation widget ("default" key)
 *
 * Resolution Strategy:
 *   1. Look for widget matching exact (category, tier_key, year, is_active)
 *   2. Fall back to "default" or "all" key for that category
 *   3. Fall back to hardcoded default widget ID
 */

import { invariant, requires } from "./index";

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

/** Hardcoded fallback widget ID (the existing widget used before tiered config) */
export const DEFAULT_WIDGET_ID = "pd5yyj";

/** Map of valid tier keys by category */
export const VALID_TIER_KEYS: Record<WidgetCategory, readonly string[]> = {
  dues: DUES_TIER_KEYS,
  rv_addon: RV_ADDON_TIER_KEYS,
  donation: DONATION_TIER_KEYS,
};

/** Widget configuration shape */
export interface WidgetConfig {
  id: string;
  category: WidgetCategory;
  tier_key: string;
  widget_id: string;
  label: string | null;
  is_active: boolean;
  year: number;
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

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
 * Assert that a widget ID is non-empty and alphanumeric.
 */
export function assertValidWidgetId(widgetId: string): void {
  requires(widgetId.length > 0, "Widget ID must not be empty");
  requires(/^[a-zA-Z0-9]+$/.test(widgetId), `Widget ID must be alphanumeric, got: "${widgetId}"`);
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * Resolve the best widget ID from a list of configs for a given category and tier key.
 *
 * Resolution order:
 *   1. Exact match: active widget with matching (category, tierKey, year)
 *   2. Fallback match: active widget with the category's fallback key (e.g., "default" or "all")
 *   3. Hardcoded default: DEFAULT_WIDGET_ID
 */
export function resolveWidgetId(widgets: WidgetConfig[], category: WidgetCategory, tierKey: string): string {
  const fallbackKey = FALLBACK_TIER_KEYS[category];

  // 1. Exact match
  const exact = widgets.find((w) => w.category === category && w.tier_key === tierKey && w.is_active);
  if (exact) return exact.widget_id;

  // 2. Fallback match (skip if tierKey is already the fallback)
  if (tierKey !== fallbackKey) {
    const fallback = widgets.find((w) => w.category === category && w.tier_key === fallbackKey && w.is_active);
    if (fallback) return fallback.widget_id;
  }

  // 3. Hardcoded default
  return DEFAULT_WIDGET_ID;
}

/**
 * Invariant: a resolved widget ID must always be alphanumeric.
 */
export function ensureResolvedWidgetId(widgetId: string): void {
  invariant(/^[a-zA-Z0-9]+$/.test(widgetId), `Resolved widget ID is not alphanumeric: "${widgetId}"`);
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
