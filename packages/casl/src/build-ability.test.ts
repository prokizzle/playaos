import { subject } from "@casl/ability";
import { describe, expect, it } from "vitest";

import { buildOrgAbility } from "./build-ability";

describe("buildOrgAbility", () => {
  it("super_admin manage-all grants destructive actions on org subjects", () => {
    const ability = buildOrgAbility("super_admin", [{ action: "manage", subject: "all", inverted: false }]);
    expect(ability.can("manage", "Member")).toBe(true);
    expect(ability.can("delete", "Payment")).toBe(true);
  });

  it("member shift rules allow read/signup but not manage", () => {
    const ability = buildOrgAbility("member", [
      { action: "read", subject: "Shift", inverted: false },
      { action: "signup", subject: "Shift", inverted: false },
      { action: "manage", subject: "Shift", inverted: true },
    ]);
    expect(ability.can("read", "Shift")).toBe(true);
    expect(ability.can("signup", "Shift")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(false);
  });

  it("content_editor can manage OrgContent but not delete members", () => {
    const ability = buildOrgAbility("content_editor", [
      { action: "manage", subject: "OrgContent", inverted: false },
      { action: "read", subject: "Member", inverted: false },
    ]);
    expect(ability.can("manage", "OrgContent")).toBe(true);
    expect(ability.can("read", "Member")).toBe(true);
    expect(ability.can("delete", "Member")).toBe(false);
  });

  it("registers cannot rules before can rules so later can rules win", () => {
    const ability = buildOrgAbility("admin", [
      { action: "delete", subject: "Member", inverted: false },
      { action: "delete", subject: "Member", inverted: true },
    ]);
    expect(ability.can("delete", "Member")).toBe(true);
  });

  it("applies rule conditions when present", () => {
    const ability = buildOrgAbility("member", [
      {
        action: "read",
        subject: "Member",
        conditions: { id: "self-1" },
        inverted: false,
      },
    ]);
    expect(ability.can("read", subject("Member", { id: "self-1" }))).toBe(true);
    expect(ability.can("read", subject("Member", { id: "other-2" }))).toBe(false);
  });
});
