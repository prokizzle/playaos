import type { ResolvedItemWithPlacement } from "@playa-os/db";
import { describe, expect, it } from "vitest";

import { toPortalPackingList } from "./packing";

function item(over: Partial<ResolvedItemWithPlacement> = {}): ResolvedItemWithPlacement {
  return {
    slug: "shelter-setup/rebar-caps",
    category: "Shelter & Setup",
    name: "Rebar caps",
    notes: "Cap exposed rebar.",
    shelters: [],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: 0,
    layer: "global",
    status: "packed",
    memberNotes: "Got mine.",
    containerId: null,
    containerName: null,
    ...over,
  };
}

describe("toPortalPackingList", () => {
  it("keys items by slug and groups categories by name", () => {
    const { categories, items } = toPortalPackingList([
      item(),
      item({ slug: "me:abc", category: "Shelter & Setup", name: "Extra blanket", layer: "personal", status: null }),
    ]);

    expect(categories).toEqual([{ id: "Shelter & Setup", name: "Shelter & Setup", sortOrder: 0 }]);
    expect(items[0]?.id).toBe("shelter-setup/rebar-caps");
    expect(items[0]?.isCustom).toBe(false);
    expect(items[0]?.memberNotes).toBe("Got mine.");
    expect(items[1]?.isCustom).toBe(true);
    expect(items[1]?.status).toBe("need");
  });
});
