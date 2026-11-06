import { type EffectiveEventFeatures, isPathEnabledForEvent } from "@playa-os/portal-data/org/event-feature-routes";
import type { SidebarNavSection } from "@playaos/ui-kit";

/**
 * Drop nav items whose capability is off for the org or the selected event, then drop sections
 * left empty. External links are never gated. Without features every item stays.
 */
export function filterNavByEventFeatures(
  sections: readonly SidebarNavSection[],
  features: EffectiveEventFeatures | undefined,
): SidebarNavSection[] {
  if (!features) return [...sections];
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => item.external || isPathEnabledForEvent(features, item.href)),
    }))
    .filter((section) => section.items.length > 0);
}
