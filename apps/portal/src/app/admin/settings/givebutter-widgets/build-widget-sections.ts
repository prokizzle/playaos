import { DONATION_TIER_KEYS, RV_ADDON_TIER_KEYS, type WidgetCategory } from "@playa-os/portal-data/contracts";

import type { TierOption } from "./build-dues-tier-options";

export interface GivebutterWidgetRow {
  id: string;
  category: string;
  tier_key: string;
  widget_id: string;
  label: string | null;
  is_active: boolean;
  year: number;
}

/** A single configured-widget row with its tier label resolved for display. */
export interface WidgetTableRow extends GivebutterWidgetRow {
  tierLabel: string;
}

export interface WidgetSection {
  category: WidgetCategory;
  title: string;
  description: string;
  tierOptions: TierOption[];
  /** The configured widgets for this category, with tier labels resolved. */
  rows: WidgetTableRow[];
  /** Keys already configured — drives the "(update)" suffix in the form select. */
  configuredKeys: Set<string>;
  /** Dues category with no configured tiers — render the zero state. */
  duesZeroState: boolean;
}

/**
 * Assemble the per-category view-models the page renders.
 *
 * Pure: takes the already-loaded widget rows and the dues tier options, and
 * derives the dues / RV add-on / donation sections — resolving each row's tier
 * label, the set of configured keys, and the dues zero-state flag. No DB access.
 */
export function buildWidgetSections(widgets: GivebutterWidgetRow[], duesTierOptions: TierOption[]): WidgetSection[] {
  const baseSections: Array<Pick<WidgetSection, "category" | "title" | "description" | "tierOptions">> = [
    {
      category: "dues",
      title: "Dues Widgets",
      description:
        'Assign a different Givebutter widget per dues tier. Members see the widget matching their selected tier. The "default" widget is used as a fallback when no tier-specific widget is configured.',
      tierOptions: duesTierOptions,
    },
    {
      category: "rv_addon",
      title: "RV Add-on Widgets",
      description:
        'Assign a Givebutter widget per RV amperage. The "all" widget is used as a fallback when no amperage-specific widget is configured.',
      tierOptions: RV_ADDON_TIER_KEYS.map((key) => ({
        key,
        label: { "30": "30 AMP", "50": "50 AMP", all: "All (fallback)" }[key],
      })),
    },
    {
      category: "donation",
      title: "Extra Donation Widget",
      description: "A standalone Givebutter widget for extra donations outside of dues.",
      tierOptions: DONATION_TIER_KEYS.map((key) => ({ key, label: "Default" })),
    },
  ];

  return baseSections.map((section) => {
    const categoryWidgets = widgets.filter((w) => w.category === section.category);
    const labelForKey = (key: string) => section.tierOptions.find((o) => o.key === key)?.label ?? key;

    return {
      ...section,
      rows: categoryWidgets.map((w) => ({ ...w, tierLabel: labelForKey(w.tier_key) })),
      configuredKeys: new Set(categoryWidgets.map((w) => w.tier_key)),
      duesZeroState: section.category === "dues" && section.tierOptions.length === 0,
    };
  });
}
