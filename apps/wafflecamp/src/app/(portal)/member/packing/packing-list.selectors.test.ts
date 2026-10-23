import { describe, expect, it } from "vitest";

import {
  computePackingProgress,
  computePackingStats,
  filterItemsByStatus,
  groupItemsByCategory,
} from "./packing-list.selectors";
import type { PackingCategory } from "./types/packing-category";
import type { PackingListItem } from "./types/packing-list-item";

const categories: PackingCategory[] = [
  { id: "cat-1", name: "Clothing", sort_order: 1 },
  { id: "cat-2", name: "Gear", sort_order: 2 },
];

const items: PackingListItem[] = [
  {
    id: "item-1",
    category_id: "cat-1",
    name: "Socks",
    priority: "must",
    notes: null,
    sort_order: 2,
    status: "review",
    isCustom: false,
  },
  {
    id: "item-2",
    category_id: "cat-1",
    name: "Jacket",
    priority: "nice",
    notes: null,
    sort_order: 1,
    status: "have",
    isCustom: false,
  },
  {
    id: "item-3",
    category_id: "cat-2",
    name: "Tent",
    priority: "must",
    notes: null,
    sort_order: 1,
    status: "need",
    isCustom: false,
  },
];

describe("computePackingStats", () => {
  it("counts items by status", () => {
    expect(computePackingStats(items)).toEqual({
      total: 3,
      review: 1,
      campHas: 0,
      have: 1,
      need: 1,
      nope: 0,
      packed: 0,
    });
  });
});

describe("computePackingProgress", () => {
  it("returns 0 when there are no items", () => {
    expect(computePackingProgress(computePackingStats([]))).toBe(0);
  });

  it("counts have, camp has, nope, and packed toward progress", () => {
    const stats = computePackingStats(items);
    expect(computePackingProgress(stats)).toBe(33);
  });
});

describe("filterItemsByStatus", () => {
  it("returns all items when filter is all", () => {
    expect(filterItemsByStatus(items, "all")).toHaveLength(3);
  });

  it("filters to a single status", () => {
    expect(filterItemsByStatus(items, "need")).toEqual([items[2]]);
  });
});

describe("groupItemsByCategory", () => {
  it("groups and sorts items within each category", () => {
    const grouped = groupItemsByCategory(categories, items);

    expect(grouped[0]?.items.map((item) => item.id)).toEqual(["item-2", "item-1"]);
    expect(grouped[1]?.items.map((item) => item.id)).toEqual(["item-3"]);
  });
});
