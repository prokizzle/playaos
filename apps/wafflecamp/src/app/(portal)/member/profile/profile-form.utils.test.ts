import { describe, expect, it } from "vitest";

import {
  getAttendanceButtonClass,
  parseContainerItemCount,
  toggleDietaryRestriction,
  toggleTeamInterest,
} from "./profile-form.utils";

describe("getAttendanceButtonClass", () => {
  it("highlights attending selection", () => {
    expect(getAttendanceButtonClass("attending", "attending")).toContain("btn-success");
  });

  it("highlights not_attending selection", () => {
    expect(getAttendanceButtonClass("not_attending", "not_attending")).toContain("btn-error");
  });

  it("highlights undecided when unset or undecided", () => {
    expect(getAttendanceButtonClass("undecided", "undecided")).toContain("btn-neutral");
    expect(getAttendanceButtonClass(null, "undecided")).toContain("btn-neutral");
  });

  it("returns base class when not selected", () => {
    expect(getAttendanceButtonClass("attending", "not_attending")).toBe(
      "btn btn-outline justify-start text-left text-sm",
    );
  });
});

describe("toggleDietaryRestriction", () => {
  it("selecting none clears other restrictions", () => {
    expect(toggleDietaryRestriction(["vegan", "gluten_free"], "none", true)).toEqual(["none"]);
  });

  it("selecting a restriction removes none", () => {
    expect(toggleDietaryRestriction(["none"], "vegan", true)).toEqual(["vegan"]);
  });

  it("unchecking removes the restriction", () => {
    expect(toggleDietaryRestriction(["vegan", "vegetarian"], "vegan", false)).toEqual(["vegetarian"]);
  });
});

describe("toggleTeamInterest", () => {
  it("adds team when checked", () => {
    expect(toggleTeamInterest(["kitchen"], "power", true)).toEqual(["kitchen", "power"]);
  });

  it("removes team when unchecked", () => {
    expect(toggleTeamInterest(["kitchen", "power"], "kitchen", false)).toEqual(["power"]);
  });
});

describe("parseContainerItemCount", () => {
  it("parses numeric strings", () => {
    expect(parseContainerItemCount("3")).toBe(3);
  });

  it("returns 0 for invalid input", () => {
    expect(parseContainerItemCount("")).toBe(0);
    expect(parseContainerItemCount("abc")).toBe(0);
  });
});
