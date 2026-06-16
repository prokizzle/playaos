import { getDuesTierKey, resolveWidgetId, type WidgetConfig } from "@playa-os/portal-data/contracts";

import type { DuesTier } from "@/lib/content";

/**
 * Pure selector: resolves the Givebutter widget id for the currently selected
 * dues tier. Wraps `resolveWidgetId(widgets, "dues", getDuesTierKey(tier))` so
 * the component's `useMemo` has no React-independent logic inline.
 */
export function selectDuesWidgetId(widgets: WidgetConfig[], selectedTier: DuesTier | null): string | null {
  const tierKey = getDuesTierKey(selectedTier);
  return resolveWidgetId(widgets, "dues", tierKey);
}
