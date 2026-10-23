import { describe, expect, it } from "vitest";

import { TRUNCATE_AT } from "./shopping-list.constants";
import { getIsLongNote, isItemAcquired } from "./shopping-list.utils";
import type { ShoppingListItem } from "./types/shopping-list-item";

const item: ShoppingListItem = {
  id: "item-1",
  category_id: "cat-1",
  name: "Socks",
  priority: "must",
  notes: null,
  sort_order: 1,
  status: "need",
  isCustom: false,
};

describe("getIsLongNote", () => {
  it("returns false for null notes", () => {
    expect(getIsLongNote(null)).toBe(false);
  });

  it("returns true when notes exceed the truncate limit", () => {
    expect(getIsLongNote("a".repeat(TRUNCATE_AT + 1))).toBe(true);
  });
});

describe("isItemAcquired", () => {
  it("returns true when server status is have and item is not locally unchecked", () => {
    expect(isItemAcquired({ ...item, status: "have" }, new Set(), new Set())).toBe(true);
  });

  it("returns false when server status is have but item is locally unchecked", () => {
    expect(isItemAcquired({ ...item, status: "have" }, new Set(), new Set(["item-1"]))).toBe(false);
  });

  it("returns true when item is optimistically checked", () => {
    expect(isItemAcquired(item, new Set(["item-1"]), new Set())).toBe(true);
  });
});
