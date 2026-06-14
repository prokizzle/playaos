import { describe, expect, it } from "vitest";

import {
  createSidebarAccessPredicate,
  isItemActive,
  selectActiveSectionTitle,
  selectVisibleSections,
} from "./SidebarNav.selectors";
import type { SidebarNavSection } from "./SidebarNav.types";

const sections: SidebarNavSection[] = [
  {
    title: "Admin",
    items: [
      { href: "/admin", label: "Admin", requiredRoles: ["admin"], exact: true },
      { href: "/admin/payments", label: "Payments", requiredRoles: ["finance"] },
    ],
  },
];

describe("SidebarNav selectors", () => {
  it("matches active internal links with exact and prefix modes", () => {
    expect(isItemActive({ href: "/admin", label: "Admin", exact: true }, "/admin/settings")).toBe(false);
    expect(isItemActive({ href: "/admin", label: "Admin" }, "/admin/settings")).toBe(true);
    expect(isItemActive({ href: "https://example.com", label: "External", external: true }, "/")).toBe(false);
  });

  it("builds the default role-based access predicate", () => {
    const allow = createSidebarAccessPredicate({ userRoles: ["finance"], isSuperuser: false });
    expect(allow({ href: "/admin", label: "Admin", requiredRoles: ["admin"] })).toBe(false);
    expect(allow({ href: "/payments", label: "Payments", requiredRoles: ["finance"] })).toBe(true);
  });

  it("treats missing isSuperuser as non-superuser", () => {
    const allow = createSidebarAccessPredicate({ userRoles: ["admin"] });
    expect(allow({ href: "/admin", label: "Admin", requiredRoles: ["admin"] })).toBe(true);
    expect(allow({ href: "/admin", label: "Admin", requiredRoles: ["finance"] })).toBe(false);
  });

  it("selects visible sections and the active section title", () => {
    const allow = createSidebarAccessPredicate({ userRoles: ["finance"], isSuperuser: false });
    const visible = selectVisibleSections(sections, allow);

    expect(visible[0]?.items.map((item) => item.label)).toEqual(["Payments"]);
    expect(selectActiveSectionTitle(visible, "/admin/payments/123")).toBe("Admin");
  });
});
