import { describe, expect, it } from "vitest";

import { buildOrgAbility } from "./build-ability";

describe("buildOrgAbility", () => {
  it("super_admin can manage all", () => {
    const ability = buildOrgAbility("super_admin", [{ action: "manage", subject: "all", inverted: false }]);
    expect(ability.can("manage", "Member")).toBe(true);
    expect(ability.can("delete", "Payment")).toBe(true);
  });

  it("member can read and signup shifts but not manage them", () => {
    const ability = buildOrgAbility("member", [
      { action: "read", subject: "Shift", inverted: false },
      { action: "signup", subject: "Shift", inverted: false },
    ]);
    expect(ability.can("read", "Shift")).toBe(true);
    expect(ability.can("signup", "Shift")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(false);
  });

  it("content_editor can manage OrgContent but not delete Members", () => {
    const ability = buildOrgAbility("content_editor", [
      { action: "manage", subject: "OrgContent", inverted: false },
      { action: "read", subject: "Member", inverted: false },
    ]);
    expect(ability.can("manage", "OrgContent")).toBe(true);
    expect(ability.can("read", "Member")).toBe(true);
    expect(ability.can("delete", "Member")).toBe(false);
  });

  it("inverted rules are treated as cannot", () => {
    const ability = buildOrgAbility("member", [
      { action: "read", subject: "Shift", inverted: false },
      { action: "manage", subject: "Shift", inverted: true },
    ]);
    expect(ability.can("read", "Shift")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(false);
  });

  it("empty rules result in no permissions", () => {
    const ability = buildOrgAbility("member", []);
    expect(ability.can("read", "Shift")).toBe(false);
    expect(ability.can("manage", "Member")).toBe(false);
  });
});
