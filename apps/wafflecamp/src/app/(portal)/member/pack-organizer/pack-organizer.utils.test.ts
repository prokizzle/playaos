import { describe, expect, it } from "vitest";

import {
  buildItemAssignmentKey,
  buildPackableItemListKey,
  filterPackableItemsBySearch,
  formatItemCount,
} from "./pack-organizer.utils";

describe("pack-organizer utils", () => {
  it("filters items by search query", () => {
    const items = [
      { id: "1", name: "Tent stakes" },
      { id: "2", name: "Water bottle" },
    ];

    expect(filterPackableItemsBySearch(items, "tent")).toEqual([{ id: "1", name: "Tent stakes" }]);
    expect(filterPackableItemsBySearch(items, "  ")).toEqual(items);
  });

  it("formats item count labels", () => {
    expect(formatItemCount(1)).toBe("1 item");
    expect(formatItemCount(3)).toBe("3 items");
  });

  it("builds stable assignment keys", () => {
    expect(buildItemAssignmentKey(false, "abc")).toBe("false-abc");
    expect(buildItemAssignmentKey(true, "abc")).toBe("true-abc");
  });

  it("builds react list keys", () => {
    expect(buildPackableItemListKey(false, "abc")).toBe("default-abc");
    expect(buildPackableItemListKey(true, "abc")).toBe("custom-abc");
  });
});
