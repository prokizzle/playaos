import type { PackingStatus } from "@/lib/contracts/packing-list";

import type { PackingCategory } from "./types/packing-category";
import type { PackingListItem } from "./types/packing-list-item";

export interface PackingStats {
  total: number;
  review: number;
  campHas: number;
  have: number;
  need: number;
  nope: number;
  packed: number;
}

export function computePackingStats(items: PackingListItem[]): PackingStats {
  return {
    total: items.length,
    review: items.filter((item) => item.status === "review").length,
    campHas: items.filter((item) => item.status === "camp_has").length,
    have: items.filter((item) => item.status === "have").length,
    need: items.filter((item) => item.status === "need").length,
    nope: items.filter((item) => item.status === "nope").length,
    packed: items.filter((item) => item.status === "packed").length,
  };
}

export function computePackingProgress(stats: PackingStats): number {
  if (stats.total === 0) {
    return 0;
  }

  return Math.round(((stats.packed + stats.have + stats.campHas + stats.nope) / stats.total) * 100);
}

export function filterItemsByStatus(items: PackingListItem[], statusFilter: PackingStatus | "all"): PackingListItem[] {
  if (statusFilter === "all") {
    return items;
  }

  return items.filter((item) => item.status === statusFilter);
}

export type CategoryWithItems = PackingCategory & { items: PackingListItem[] };

export function groupItemsByCategory(categories: PackingCategory[], items: PackingListItem[]): CategoryWithItems[] {
  return categories.map((category) => ({
    ...category,
    items: items
      .filter((item) => item.category_id === category.id)
      .sort((left, right) => left.sort_order - right.sort_order),
  }));
}
