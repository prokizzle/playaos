import { getDuesTierKey, resolveWidgetId, type WidgetConfig } from "@playa-os/portal-data/contracts";

import type { DuesTier } from "@/lib/content";

/**
 * Pure selector: resolves the Givebutter widget id for the currently selected
 * dues tier. Requires an explicit tier (PLA-218) — a null selection must not
 * fall through to the camp's `default` widget via `getDuesTierKey(null)`.
 */
export function selectDuesWidgetId(widgets: WidgetConfig[], selectedTier: DuesTier | null): string | null {
  if (selectedTier == null) return null;
  const tierKey = getDuesTierKey(selectedTier);
  return resolveWidgetId(widgets, "dues", tierKey);
}
