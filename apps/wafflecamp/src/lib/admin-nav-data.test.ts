import { describe, expect, it } from "vitest";

import { isNavItemActive, navSections, sectionContainsPath } from "./admin-nav-data";

const membersSection = navSections.find((section) => section.title === "Members");
const memberHrefs = membersSection?.items.map((item) => item.href) ?? [];

describe("admin nav data", () => {
  it("includes Photos under Members", () => {
    expect(membersSection).toBeDefined();
    expect(membersSection?.items.map((item) => item.href)).toContain("/admin/members/photos");
  });
});

describe("isNavItemActive", () => {
  it("highlights Photos without also highlighting Members", () => {
    expect(isNavItemActive("/admin/members/photos", "/admin/members/photos", memberHrefs)).toBe(true);
    expect(isNavItemActive("/admin/members/photos", "/admin/members", memberHrefs)).toBe(false);
  });

  it("still highlights Members on a member detail page", () => {
    expect(isNavItemActive("/admin/members/abc-123", "/admin/members", memberHrefs)).toBe(true);
    expect(isNavItemActive("/admin/members/abc-123", "/admin/members/photos", memberHrefs)).toBe(false);
  });
});

describe("sectionContainsPath", () => {
  it("opens the Members section on the photos page", () => {
    expect(membersSection).toBeDefined();
    if (!membersSection) return;
    expect(sectionContainsPath(membersSection, "/admin/members/photos")).toBe(true);
  });
});
