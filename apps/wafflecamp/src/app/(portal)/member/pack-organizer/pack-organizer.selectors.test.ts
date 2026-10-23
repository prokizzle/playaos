import { describe, expect, it } from "vitest";

import {
  buildAssignedItemIdSets,
  buildBinItemCountMap,
  buildPackableIdSets,
  buildUnassignedPackableItems,
  computeAssignmentProgress,
  countAssignedPackableItems,
  getUnassignedDefaultItemIds,
  isPackableStatus,
  mapBinsWithItemCounts,
  mapUnassignedCustomItems,
  resolveAssignedItemsForBin,
} from "./pack-organizer.selectors";

describe("pack-organizer selectors", () => {
  it("identifies packable statuses", () => {
    expect(isPackableStatus("have")).toBe(true);
    expect(isPackableStatus("need")).toBe(true);
    expect(isPackableStatus("packed")).toBe(false);
  });

  it("builds assigned item id sets from bin items", () => {
    expect(
      buildAssignedItemIdSets([
        { bin_id: "b1", item_id: "i1", custom_item_id: null },
        { bin_id: "b2", item_id: null, custom_item_id: "c1" },
      ]),
    ).toEqual({
      assignedItemIds: new Set(["i1"]),
      assignedCustomItemIds: new Set(["c1"]),
    });
  });

  it("counts items per bin", () => {
    expect(
      buildBinItemCountMap([
        { bin_id: "b1", item_id: "i1", custom_item_id: null },
        { bin_id: "b1", item_id: "i2", custom_item_id: null },
        { bin_id: "b2", item_id: "i3", custom_item_id: null },
      ]),
    ).toEqual({ b1: 2, b2: 1 });
  });

  it("maps bins with counts", () => {
    expect(
      mapBinsWithItemCounts(
        [
          { id: "b2", sort_order: 2 },
          { id: "b1", sort_order: 1 },
        ],
        { b1: 3, b2: 1 },
      ),
    ).toEqual([
      { id: "b2", sort_order: 2, itemCount: 1 },
      { id: "b1", sort_order: 1, itemCount: 3 },
    ]);
  });

  it("builds packable id sets", () => {
    expect(
      buildPackableIdSets(
        [
          { item_id: "i1", status: "have" },
          { item_id: "i2", status: "packed" },
        ],
        [
          { id: "c1", status: "need" },
          { id: "c2", status: "nope" },
        ],
      ),
    ).toEqual({
      packableDefaultIds: new Set(["i1"]),
      packableCustomIds: new Set(["c1"]),
    });
  });

  it("gets unassigned default item ids", () => {
    expect(
      getUnassignedDefaultItemIds(
        [
          { item_id: "i1", status: "have" },
          { item_id: "i2", status: "need" },
          { item_id: "i3", status: "packed" },
        ],
        new Set(["i1"]),
      ),
    ).toEqual(["i2"]);
  });

  it("maps unassigned custom items", () => {
    expect(
      mapUnassignedCustomItems(
        [
          { id: "c1", name: "Snacks", priority: "optional", status: "have" },
          { id: "c2", name: "Packed custom", priority: "must", status: "packed" },
        ],
        new Set(),
      ),
    ).toEqual([{ id: "c1", name: "Snacks", priority: "optional", isCustom: true }]);
  });

  it("builds unassigned packable items", () => {
    expect(
      buildUnassignedPackableItems(
        [{ id: "i1", name: "Tent", priority: "must" }],
        [{ id: "c1", name: "Snacks", priority: "optional", status: "need" }],
        new Set(),
      ),
    ).toEqual([
      { id: "i1", name: "Tent", priority: "must", isCustom: false },
      { id: "c1", name: "Snacks", priority: "optional", isCustom: true },
    ]);

    expect(
      buildUnassignedPackableItems(
        [{ id: "i1", name: "Tent", priority: "must" }],
        [{ id: "c1", name: "Snacks", priority: "optional", status: "need" }],
        new Set(["c1"]),
      ),
    ).toEqual([{ id: "i1", name: "Tent", priority: "must", isCustom: false }]);
  });

  it("counts assigned packable items", () => {
    expect(
      countAssignedPackableItems(
        [
          { bin_id: "b1", item_id: "i1", custom_item_id: null },
          { bin_id: "b1", item_id: "i2", custom_item_id: null },
          { bin_id: "b1", item_id: null, custom_item_id: "c1" },
        ],
        new Set(["i1"]),
        new Set(["c1"]),
      ),
    ).toBe(2);
  });

  it("computes assignment progress", () => {
    expect(computeAssignmentProgress(2, 5)).toEqual({
      assignedCount: 2,
      totalPackableItems: 5,
      progressPercent: 40,
    });
    expect(computeAssignmentProgress(0, 0)).toEqual({
      assignedCount: 0,
      totalPackableItems: 0,
      progressPercent: 100,
    });
  });

  it("resolves assigned items for a bin with unknown fallback", () => {
    expect(
      resolveAssignedItemsForBin(
        [
          { bin_id: "b1", item_id: "i1", custom_item_id: null },
          { bin_id: "b1", item_id: "missing", custom_item_id: null },
          { bin_id: "b1", item_id: null, custom_item_id: "c1" },
        ],
        [{ id: "i1", name: "Tent", priority: "must" }],
        [{ id: "c1", name: "Snacks", priority: "optional" }],
      ),
    ).toEqual([
      { id: "i1", name: "Tent", priority: "must", isCustom: false },
      { id: "missing", name: "Unknown", priority: null, isCustom: false },
      { id: "c1", name: "Snacks", priority: "optional", isCustom: true },
    ]);
  });
});
