import { describe, expect, it } from "vitest";

import { adminCommandPaletteItems, adminNavSections } from "./admin-nav-data";

describe("adminNavSections", () => {
  const items = adminNavSections.flatMap((s) => s.items);

  it("every internal item href is under /admin/", () => {
    for (const item of items) {
      if (item.external) continue;
      expect(item.href.startsWith("/admin/")).toBe(true);
    }
  });

  it("has no duplicate hrefs", () => {
    const hrefs = items.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("lists Photos under Members with exact match so nested photo routes stay exclusive", () => {
    const members = adminNavSections.find((s) => s.title === "Members");
    const photos = members?.items.find((i) => i.href === "/admin/photos");
    expect(photos?.label).toBe("Photos");
    expect(photos?.exact).toBe(true);
    expect(adminCommandPaletteItems().some((i) => i.href === "/admin/photos" && i.label === "Photos")).toBe(true);
  });

  it("gates finance/sensitive routes with requiredRoles", () => {
    const payments = items.find((i) => i.href === "/admin/payments");
    expect(payments?.requiredRoles).toContain("finance");
  });

  it("lists Vendors under Finance, gated on finance only (the vendor pages and actions require finance)", () => {
    const finance = adminNavSections.find((s) => s.title === "Finance");
    const vendors = finance?.items.find((i) => i.href === "/admin/vendors");
    expect(vendors?.requiredRoles).toEqual(["finance"]);
    expect(items.filter((i) => i.href === "/admin/vendors")).toHaveLength(1);
  });

  it("marks parent items that share a prefix with a sibling child as exact", () => {
    // Any internal item whose href is a strict prefix of another item's href
    // must be exact, or prefix-matching would light up both parent and child.
    const hrefs = items.filter((i) => !i.external).map((i) => i.href);
    const parentsWithChildren = items.filter(
      (i) => !i.external && hrefs.some((other) => other !== i.href && other.startsWith(`${i.href}/`)),
    );
    expect(parentsWithChildren.length).toBeGreaterThan(0);
    for (const parent of parentsWithChildren) {
      expect(parent.exact, `${parent.href} shares a prefix with a child and must be exact`).toBe(true);
    }
  });
});
