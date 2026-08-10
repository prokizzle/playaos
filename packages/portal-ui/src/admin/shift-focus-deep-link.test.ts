import { describe, expect, it } from "vitest";

import { resolveShiftFocusTarget } from "./shift-focus-deep-link";

describe("resolveShiftFocusTarget (PLA-346)", () => {
  const shifts = [
    { id: "shift-a", shift_date: "2026-08-20", shift_type_name: "Kitchen" },
    { id: "shift-b", shift_date: "2026-08-21", shift_type_name: "Gate" },
  ];

  it("returns null when focus is missing or blank", () => {
    expect(resolveShiftFocusTarget(undefined, shifts)).toBeNull();
    expect(resolveShiftFocusTarget("   ", shifts)).toBeNull();
  });

  it("returns null when the id is not in the loaded shift list", () => {
    expect(resolveShiftFocusTarget("missing", shifts)).toBeNull();
  });

  it("trims whitespace and returns the matching shift row", () => {
    expect(resolveShiftFocusTarget("  shift-b  ", shifts)).toEqual(shifts[1]);
  });
});
