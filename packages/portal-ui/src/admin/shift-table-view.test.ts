import { describe, expect, it } from "vitest";

import { getShiftRoleGroups } from "./shift-role-groups";

describe("getShiftRoleGroups", () => {
  it("treats waffle roles as service shift roles", () => {
    const groups = getShiftRoleGroups([
      { value: "waffle_lead", label: "Waffle Lead", group: "waffle" },
      { value: "water", label: "Water", group: "camp" },
      { value: "floater", label: "Floater", group: "general" },
    ]);

    expect(groups.serviceRoles.map((role) => role.value)).toEqual(["waffle_lead", "floater"]);
    expect(groups.campRoles.map((role) => role.value)).toEqual(["water"]);
  });
});
