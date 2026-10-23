import { describe, expect, it } from "vitest";

import { asOneToManyRows } from "./postgrest-embed-relations";

describe("asOneToManyRows", () => {
  it("returns empty array for null", () => {
    expect(asOneToManyRows(null)).toEqual([]);
  });

  it("returns empty array for undefined", () => {
    expect(asOneToManyRows(undefined)).toEqual([]);
  });

  it("returns the same array when input is already an array", () => {
    const arr = [{ id: 1 }, { id: 2 }];
    expect(asOneToManyRows(arr)).toBe(arr);
  });

  it("wraps a single non-array value in an array", () => {
    const item = { id: 1, name: "test" };
    expect(asOneToManyRows(item)).toEqual([item]);
  });
});
