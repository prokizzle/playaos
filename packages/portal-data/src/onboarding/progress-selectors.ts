import type { OnboardingCompletionCounts, OnboardingItem, OnboardingItemDef } from "./progress-types";

export function selectOnboardingItemsForPreset(
  items: OnboardingItemDef[],
  preset: string,
): Omit<OnboardingItem, "completed">[] {
  return items.filter((item) => !item.excludePresets.includes(preset)).map(({ excludePresets: _, ...item }) => item);
}

export function buildCompletionMap(counts: OnboardingCompletionCounts): Record<string, boolean> {
  return {
    invite_team: counts.adminCount >= 2,
    setup_fees: counts.feeCount > 0,
    connect_givebutter: counts.givebutterCount > 0,
    create_shifts: counts.shiftTypeCount > 0,
    add_document: counts.docCount > 0,
    open_applications: false,
    connect_google: false,
  };
}

export function selectCompletedOnboardingItems(
  itemDefs: Omit<OnboardingItem, "completed">[],
  completionMap: Record<string, boolean>,
): OnboardingItem[] {
  return itemDefs.map((def) => ({
    ...def,
    completed: completionMap[def.id] ?? false,
  }));
}
