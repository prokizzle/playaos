import { describe, expect, it } from "vitest";

import { joinList, strCell } from "./selectors";

describe("strCell", () => {
  it("maps nullish, NaN and Infinity to the empty string", () => {
    expect(strCell(null)).toBe("");
    expect(strCell(undefined)).toBe("");
    expect(strCell(Number.NaN)).toBe("");
    expect(strCell(Number.POSITIVE_INFINITY)).toBe("");
  });

  it("renders booleans as Yes/No, not true/false", () => {
    expect(strCell(true)).toBe("Yes");
    expect(strCell(false)).toBe("No");
  });

  it("stringifies numbers and strings", () => {
    expect(strCell(5)).toBe("5");
    expect(strCell(0)).toBe("0");
    expect(strCell("hello")).toBe("hello");
  });
});

describe("joinList", () => {
  it("returns the empty string for falsy input", () => {
    expect(joinList(undefined)).toBe("");
    expect(joinList(null)).toBe("");
    expect(joinList("")).toBe("");
    expect(joinList([])).toBe("");
  });

  it("passes strings through unchanged", () => {
    expect(joinList("vegan")).toBe("vegan");
  });

  it("joins arrays with a semicolon-space separator", () => {
    expect(joinList(["vegan", "gluten_free"])).toBe("vegan; gluten_free");
  });
});
