import type { SidebarNavSection } from "@playaos/ui-kit";

import { SUPER_ADMIN_ONLY_HREFS } from "./settings-nav-data";

/**
 * Drops super-admin-only items (and any section left with no items) for
 * non-super-admin viewers; returns all sections unchanged for super admins.
 */
export function selectVisibleSettingsNavSections(
  sections: SidebarNavSection[],
  isSuperAdmin: boolean,
): SidebarNavSection[] {
  if (isSuperAdmin) return sections;

  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => !SUPER_ADMIN_ONLY_HREFS.has(item.href)),
    }))
    .filter((section) => section.items.length > 0);
}
