import { describe, expect, it } from "vitest";

import { TRUNCATE_AT } from "./packing-list.constants";
import { getIsLongNote } from "./packing-list.utils";

describe("getIsLongNote", () => {
  it("returns false for null notes", () => {
    expect(getIsLongNote(null)).toBe(false);
  });

  it("returns false when notes are at the truncate limit", () => {
    expect(getIsLongNote("a".repeat(TRUNCATE_AT))).toBe(false);
  });

  it("returns true when notes exceed the truncate limit", () => {
    expect(getIsLongNote("a".repeat(TRUNCATE_AT + 1))).toBe(true);
  });
});
