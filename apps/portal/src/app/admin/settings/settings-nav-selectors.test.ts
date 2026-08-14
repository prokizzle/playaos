import { describe, expect, it } from "vitest";

import { selectVisibleSettingsNavSections } from "./settings-nav-selectors";

const sections = [
  {
    title: "Members",
    items: [
      { href: "/admin/settings/member-features", label: "Member Features" },
      { href: "/admin/settings/auth", label: "Sign-in Options" },
    ],
  },
  {
    title: "Integrations",
    items: [
      { href: "/admin/settings/cron", label: "Cron & Reminders" },
      { href: "/admin/settings/queues", label: "Queues" },
    ],
  },
  {
    title: "Appearance",
    items: [{ href: "/admin/settings/branding", label: "Branding" }],
  },
];

describe("selectVisibleSettingsNavSections", () => {
  it("returns every section and item unchanged for a super admin", () => {
    expect(selectVisibleSettingsNavSections(sections, true)).toBe(sections);
  });

  it("drops super-admin-only items for a non-super-admin", () => {
    const result = selectVisibleSettingsNavSections(sections, false);
    const members = result.find((s) => s.title === "Members");
    expect(members?.items.map((i) => i.href)).toEqual(["/admin/settings/member-features"]);
  });

  it("drops a section entirely once every item in it is super-admin-only", () => {
    const result = selectVisibleSettingsNavSections(sections, false);
    expect(result.find((s) => s.title === "Integrations")).toBeUndefined();
  });

  it("keeps a section untouched when none of its items are super-admin-only", () => {
    const result = selectVisibleSettingsNavSections(sections, false);
    const appearance = result.find((s) => s.title === "Appearance");
    expect(appearance?.items).toEqual([{ href: "/admin/settings/branding", label: "Branding" }]);
  });
});
