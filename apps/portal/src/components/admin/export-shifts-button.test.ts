import { describe, expect, it } from "vitest";

import { getLeadRoleSlugs } from "./export-shifts-button";

describe("getLeadRoleSlugs", () => {
  it("falls back to legacy lead roles when no configured role is marked as lead", () => {
    expect(
      getLeadRoleSlugs([
        { value: "volunteer", label: "Volunteer", isLead: false },
        { value: "waffle_slinger", label: "Waffle Slinger" },
      ]),
    ).toEqual(["lead", "responsible_adult"]);
  });

  it("uses configured lead roles when present", () => {
    expect(
      getLeadRoleSlugs([
        { value: "captain", label: "Captain", isLead: true },
        { value: "volunteer", label: "Volunteer", isLead: false },
      ]),
    ).toEqual(["captain"]);
  });
});
