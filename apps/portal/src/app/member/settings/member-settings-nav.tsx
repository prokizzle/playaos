"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { SidebarNav, type SidebarNavSection } from "@playaos/ui-kit";
import { Bell, Palette, Shield } from "lucide-react";

/** Member settings panes. Mirrors the admin settings two-pane pattern (no link-hub hop). */
const settingsNavSections: SidebarNavSection[] = [
  {
    items: [
      { href: "/member/settings/account", label: "Account & Security", icon: Shield },
      { href: "/member/settings/theme", label: "Appearance", icon: Palette },
      { href: "/member/settings/preferences", label: "Preferences", icon: Bell },
    ],
  },
];

export function MemberSettingsNav() {
  const pathname = usePathname();
  return <SidebarNav sections={settingsNavSections} currentPath={pathname} linkComponent={Link} accordion={false} />;
}
