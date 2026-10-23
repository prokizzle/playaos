import { describe, expect, it } from "vitest";

import { computeShoppingProgress, computeShoppingStats, sortShoppingItems } from "./shopping-list.selectors";
import type { ShoppingListItem } from "./types/shopping-list-item";

const items: ShoppingListItem[] = [
  {
    id: "item-1",
    category_id: "cat-1",
    name: "Socks",
    priority: "must",
    notes: null,
    sort_order: 1,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-2",
    category_id: "cat-1",
    name: "Jacket",
    priority: "nice",
    notes: null,
    sort_order: 2,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-3",
    category_id: "cat-2",
    name: "Tent",
    priority: "must",
    notes: null,
    sort_order: 3,
    status: "have",
    isCustom: false,
  },
  {
    id: "item-4",
    category_id: "cat-2",
    name: "Lantern",
    priority: "optional",
    notes: null,
    sort_order: 4,
    status: "have",
    isCustom: true,
  },
];

describe("sortShoppingItems", () => {
  it("sorts incomplete items before complete, then by priority", () => {
    const sorted = sortShoppingItems(items, new Set(), new Set());
    expect(sorted.map((item) => item.id)).toEqual(["item-1", "item-2", "item-3", "item-4"]);
  });

  it("treats optimistically checked items as acquired", () => {
    const sorted = sortShoppingItems(items, new Set(["item-1"]), new Set());
    expect(sorted.map((item) => item.id)).toEqual(["item-2", "item-1", "item-3", "item-4"]);
  });
});

describe("computeShoppingStats", () => {
  it("counts acquired and priority totals", () => {
    expect(computeShoppingStats(items, new Set(), new Set())).toEqual({
      totalCount: 4,
      acquiredCount: 2,
      mustCount: 2,
      niceCount: 1,
      optionalCount: 1,
    });
  });
});

describe("computeShoppingProgress", () => {
  it("returns 100 when there are no items", () => {
    expect(computeShoppingProgress(0, 0)).toBe(100);
  });

  it("returns rounded percent acquired", () => {
    expect(computeShoppingProgress(1, 4)).toBe(25);
  });
});
