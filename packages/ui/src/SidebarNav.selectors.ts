import type { SidebarNavItem, SidebarNavSection } from "./SidebarNav.types";

export function isItemActive(item: SidebarNavItem, currentPath: string): boolean {
  if (item.external) return false;
  return item.exact ? currentPath === item.href : currentPath === item.href || currentPath.startsWith(`${item.href}/`);
}

export function createSidebarAccessPredicate(input: {
  canAccess?: (item: SidebarNavItem) => boolean;
  userRoles?: string[];
  isSuperuser?: boolean;
}): (item: SidebarNavItem) => boolean {
  if (input.canAccess) return input.canAccess;

  return (item) => {
    if (input.isSuperuser === true) return true;
    if (input.userRoles === undefined) return true;
    if (!item.requiredRoles || item.requiredRoles.length === 0) return true;
    return item.requiredRoles.some((role) => input.userRoles?.includes(role));
  };
}

export function selectVisibleSections(
  sections: SidebarNavSection[],
  allow: (item: SidebarNavItem) => boolean,
): SidebarNavSection[] {
  return sections
    .map((section) => ({ ...section, items: section.items.filter(allow) }))
    .filter((s) => s.items.length > 0);
}

export function selectActiveSectionTitle(sections: SidebarNavSection[], currentPath: string): string | undefined {
  return sections.find((section) => section.title && section.items.some((item) => isItemActive(item, currentPath)))
    ?.title;
}
