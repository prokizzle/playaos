"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { SidebarNav } from "@playaos/ui-kit";

import { settingsNavSections } from "./settings-nav-data";
import { selectVisibleSettingsNavSections } from "./settings-nav-selectors";

interface SettingsNavProps {
  adminRoles: string[];
  isFullAdmin: boolean;
  isSuperAdmin: boolean;
}

export function SettingsNav({ adminRoles, isFullAdmin, isSuperAdmin }: SettingsNavProps) {
  const pathname = usePathname();
  const sections = selectVisibleSettingsNavSections(settingsNavSections, isSuperAdmin);

  return (
    <SidebarNav
      sections={sections}
      currentPath={pathname}
      linkComponent={Link}
      userRoles={adminRoles}
      isSuperuser={isFullAdmin}
      accordion={false}
    />
  );
}
