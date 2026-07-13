"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { SidebarNav, type SidebarNavSection } from "@playaos/ui-kit";
import {
  Award,
  Bell,
  Bike,
  Calendar,
  CalendarDays,
  ClipboardList,
  Clock,
  CreditCard,
  Database,
  FileSliders,
  Package,
  Palette,
  Shield,
  SlidersHorizontal,
  Sun,
  Tag,
  Users,
  Wrench,
} from "lucide-react";

// auth, cron, queues pages redirect non-super_admin users — hide from regular admins
const SUPER_ADMIN_ONLY_HREFS = new Set(["/admin/settings/auth", "/admin/settings/cron", "/admin/settings/queues"]);

const settingsNavSections: SidebarNavSection[] = [
  {
    items: [{ href: "/admin/settings", label: "General", icon: SlidersHorizontal, exact: true }],
  },
  {
    title: "Members",
    items: [
      { href: "/admin/settings/member-features", label: "Member Features", icon: FileSliders },
      { href: "/admin/settings/questionnaire", label: "Onboarding Questionnaire", icon: ClipboardList },
      { href: "/admin/settings/auth", label: "Sign-in Options", icon: Shield },
      {
        href: "/admin/settings/scheduling",
        label: "Vibe Check Scheduling",
        icon: Calendar,
        requiredRoles: ["membership"],
      },
    ],
  },
  {
    title: "Finance",
    items: [
      { href: "/admin/settings/fees", label: "Dues Tiers", icon: CreditCard, requiredRoles: ["finance"] },
      { href: "/admin/settings/discounts", label: "Discounts", icon: Tag, requiredRoles: ["finance"] },
      { href: "/admin/settings/dues-perks", label: "Dues Perks", icon: Award, requiredRoles: ["finance"] },
      {
        href: "/admin/settings/givebutter-widgets",
        label: "Givebutter Widgets",
        icon: Bike,
        requiredRoles: ["finance"],
      },
    ],
  },
  {
    title: "Camp",
    items: [
      { href: "/admin/settings/commitments", label: "Commitments", icon: Users, requiredRoles: ["finance"] },
      { href: "/admin/settings/add-ons", label: "Add-ons", icon: Package, requiredRoles: ["finance"] },
      { href: "/admin/settings/services", label: "Camp Services", icon: Wrench, requiredRoles: ["operations"] },
      { href: "/admin/settings/dates", label: "Important Dates", icon: CalendarDays },
      { href: "/admin/settings/years", label: "Camp Years", icon: CalendarDays },
      { href: "/admin/settings/teams", label: "Teams", icon: Users },
    ],
  },
  {
    title: "Appearance",
    items: [
      { href: "/admin/settings/branding", label: "Branding", icon: Palette },
      { href: "/admin/settings/theme", label: "Theme", icon: Sun },
    ],
  },
  {
    title: "Integrations",
    items: [
      { href: "/admin/settings/integrations", label: "Integrations", icon: Database },
      { href: "/admin/settings/cron", label: "Cron & Reminders", icon: Clock },
      { href: "/admin/settings/queues", label: "Queues", icon: Bell },
    ],
  },
];

interface SettingsNavProps {
  adminRoles: string[];
  isFullAdmin: boolean;
  isSuperAdmin: boolean;
}

export function SettingsNav({ adminRoles, isFullAdmin, isSuperAdmin }: SettingsNavProps) {
  const pathname = usePathname();

  const sections = isSuperAdmin
    ? settingsNavSections
    : settingsNavSections
        .map((section) => ({
          ...section,
          items: section.items.filter((item) => !SUPER_ADMIN_ONLY_HREFS.has(item.href)),
        }))
        .filter((section) => section.items.length > 0);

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
