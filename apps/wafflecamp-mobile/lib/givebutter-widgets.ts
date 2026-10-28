/**
 * Givebutter Widget Resolution
 *
 * Simplified port of admin app's givebutter-widgets.ts for mobile.
 * Resolves (category, tier_key) → widget ID with 3-tier fallback.
 */

export type WidgetCategory = 'dues' | 'rv_addon' | 'donation';

export interface WidgetConfig {
  id: string;
  category: WidgetCategory;
  tier_key: string;
  widget_id: string;
  label: string | null;
  is_active: boolean;
  year: number;
}

/** Hardcoded fallback widget ID (the existing widget used before tiered config) */
export const DEFAULT_WIDGET_ID = 'pd5yyj';

/** Fallback key per category */
const FALLBACK_TIER_KEYS: Record<WidgetCategory, string> = {
  dues: 'default',
  rv_addon: 'all',
  donation: 'default',
};

const DUES_TIER_KEYS = ['base', 'standard', 'supporter', 'patron', 'default'] as const;

/**
 * Resolve the best widget ID from a list of configs.
 *
 * Resolution order:
 *   1. Exact match: active widget with matching (category, tierKey)
 *   2. Fallback match: active widget with the category's fallback key
 *   3. Hardcoded default: DEFAULT_WIDGET_ID
 */
export function resolveWidgetId(
  widgets: WidgetConfig[],
  category: WidgetCategory,
  tierKey: string,
): string {
  const fallbackKey = FALLBACK_TIER_KEYS[category];

  const exact = widgets.find(
    (w) => w.category === category && w.tier_key === tierKey && w.is_active,
  );
  if (exact) return exact.widget_id;

  if (tierKey !== fallbackKey) {
    const fallback = widgets.find(
      (w) => w.category === category && w.tier_key === fallbackKey && w.is_active,
    );
    if (fallback) return fallback.widget_id;
  }

  return DEFAULT_WIDGET_ID;
}

/**
 * Map a DuesTier selection to the widget tier key.
 */
export function getDuesTierKey(selectedTier: string | null): string {
  if (!selectedTier) return 'default';
  return (DUES_TIER_KEYS as readonly string[]).includes(selectedTier) ? selectedTier : 'default';
}
