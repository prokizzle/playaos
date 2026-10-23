import { describe, expect, it } from "vitest";

import { joinList, strCell } from "./sheets-unified-export.selectors";

describe("strCell", () => {
  it("returns empty string for null", () => expect(strCell(null)).toBe(""));
  it("returns empty string for undefined", () => expect(strCell(undefined)).toBe(""));
  it("returns 'Yes' for boolean true", () => expect(strCell(true)).toBe("Yes"));
  it("returns 'No' for boolean false", () => expect(strCell(false)).toBe("No"));
  it("converts a finite number to string", () => expect(strCell(42)).toBe("42"));
  it("returns empty string for non-finite number", () => expect(strCell(Infinity)).toBe(""));
  it("converts NaN (non-finite) to empty string", () => expect(strCell(NaN)).toBe(""));
  it("converts a regular string to itself", () => expect(strCell("hello")).toBe("hello"));
  it("converts an object via String()", () => expect(strCell({ toString: () => "obj" })).toBe("obj"));
});

describe("joinList", () => {
  it("returns empty string for null", () => expect(joinList(null)).toBe(""));
  it("returns empty string for undefined", () => expect(joinList(undefined)).toBe(""));
  it("returns the string itself when passed a string", () => expect(joinList("foo")).toBe("foo"));
  it("returns empty string for an empty array", () => expect(joinList([])).toBe(""));
  it("joins array elements with semicolons", () => expect(joinList(["a", "b", "c"])).toBe("a; b; c"));
  it("returns single element without separator", () => expect(joinList(["only"])).toBe("only"));
});
