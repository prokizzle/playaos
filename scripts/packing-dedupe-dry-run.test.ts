import { describe, expect, it } from "vitest";

import { classifyCampRow } from "./packing-dedupe-dry-run";

const baseNames = new Map([["Goggles", "dust-weather/goggles"]]);

describe("classifyCampRow", () => {
  it("keeps a row with no base counterpart", () => {
    expect(classifyCampRow({ name: "Camp shade shift", notes: null }, baseNames, false)).toBe("keep");
  });

  it("deletes an untouched, unedited duplicate of a base item", () => {
    expect(classifyCampRow({ name: "Goggles", notes: null }, baseNames, false)).toBe("delete");
  });

  it("converts an edited duplicate to an override rather than deleting the edit", () => {
    expect(classifyCampRow({ name: "Goggles", notes: "Camp has spares" }, baseNames, false)).toBe("override");
  });

  it("converts a duplicate that a member has status on, even when unedited", () => {
    // Deleting this row orphans a member's checkmark. Status outranks tidiness.
    expect(classifyCampRow({ name: "Goggles", notes: null }, baseNames, true)).toBe("override");
  });
});
