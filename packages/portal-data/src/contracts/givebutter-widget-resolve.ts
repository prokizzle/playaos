/**
 * Givebutter Widget Resolution
 *
 * Picks the best widget ID for a (category, tierKey) from a camp's configured
 * widgets, plus the widget-ID validity assertions.
 *
 * Resolution Strategy:
 *   1. Look for widget matching exact (category, tier_key, is_active) — callers pre-filter by year
 *   2. Fall back to "default" or "all" key for that category
 *   3. Return null (no widget configured for this camp)
 */

import { FALLBACK_TIER_KEYS, type WidgetCategory } from "./givebutter-widget-keys";
import { invariant, requires } from "./index";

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

/**
 * Assert that a widget ID is non-empty and alphanumeric.
 */
export function assertValidWidgetId(widgetId: string): void {
  requires(widgetId.length > 0, "Widget ID must not be empty");
  requires(/^[a-zA-Z0-9]+$/.test(widgetId), `Widget ID must be alphanumeric, got: "${widgetId}"`);
}

/**
 * Resolve the best widget ID from a list of configs for a given category and tier key.
 *
 * Resolution order:
 *   1. Exact match: active widget with matching (category, tier_key) — callers pre-filter by year
 *   2. Fallback match: active widget with the category's fallback key (e.g., "default" or "all")
 *   3. Nothing configured: return null (callers render no widget). We must NOT fall back to a
 *      hardcoded widget ID — that leaks another camp's payment widget into an unconfigured camp.
 */
export function resolveWidgetId(widgets: WidgetConfig[], category: WidgetCategory, tierKey: string): string | null {
  const fallbackKey = FALLBACK_TIER_KEYS[category];

  // 1. Exact match
  const exact = widgets.find((w) => w.category === category && w.tier_key === tierKey && w.is_active);
  if (exact) return exact.widget_id;

  // 2. Fallback match (skip if tierKey is already the fallback)
  if (tierKey !== fallbackKey) {
    const fallback = widgets.find((w) => w.category === category && w.tier_key === fallbackKey && w.is_active);
    if (fallback) return fallback.widget_id;
  }

  // 3. Nothing configured for this camp — render no widget rather than leak a hardcoded one.
  return null;
}

/**
 * Invariant: a resolved widget ID must always be alphanumeric.
 */
export function ensureResolvedWidgetId(widgetId: string): void {
  invariant(/^[a-zA-Z0-9]+$/.test(widgetId), `Resolved widget ID is not alphanumeric: "${widgetId}"`);
}
