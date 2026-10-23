import {
  Archive,
  BarChart3,
  Bell,
  Bike,
  BookOpen,
  Calendar,
  CalendarDays,
  Camera,
  Car,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  Home,
  LayoutDashboard,
  Mail,
  Palette,
  Receipt,
  Shirt,
  Tag,
  Ticket,
  UserCog,
  Users,
  UtensilsCrossed,
} from "lucide-react";

import type { AdminRole } from "@/lib/auth/abilities";
import type { DispositionedNavItem } from "@/lib/playaos/nav";

/** `playaos` marks ADR-103 link-out / hide entries; see `navForBackend()`. */
export interface NavItem extends DispositionedNavItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredRoles?: AdminRole[];
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export interface SettingsItem extends DispositionedNavItem {
  label: string;
  requiredRoles?: AdminRole[];
}

/** Flat nav item with its section title included — used by the command palette. */
export interface NavItemFlat extends NavItem {
  section: string;
}

export const navSections: NavSection[] = [
  {
    // Top-level (no header)
    items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Members",
    items: [
      { href: "/admin/applications", label: "Applications", icon: ClipboardList },
      { href: "/admin/members", label: "Members", icon: Users },
      { href: "/admin/members/photos", label: "Photos", icon: Camera },
      { href: "/admin/accounts", label: "Accounts", icon: UserCog },
      { href: "/admin/member-tags", label: "Member Tags", icon: Tag },
    ],
  },
  {
    title: "Finance",
    items: [
      { href: "/admin/payments", label: "Payments", icon: CreditCard, requiredRoles: ["finance"] },
      { href: "/admin/dues", label: "Dues", icon: Receipt, requiredRoles: ["finance"] },
      {
        href: "/admin/scholarships",
        label: "Scholarships",
        icon: GraduationCap,
        requiredRoles: ["finance", "scholarship"],
      },
    ],
  },
  {
    title: "Camp",
    items: [
      { href: "/admin/shelters", label: "Shelters", icon: Home },
      { href: "/admin/shifts", label: "Shifts", icon: Calendar },
      { href: "/admin/packing-list", label: "Packing List", icon: ClipboardList },
    ],
  },
  {
    title: "Logistics",
    items: [
      { href: "/admin/tickets", label: "Tickets", icon: Ticket },
      { href: "/admin/sap", label: "Early Arrival", icon: Car },
      { href: "/admin/bikes", label: "Bike Fleet", icon: Bike },
    ],
  },
  {
    title: "Communications",
    items: [
      { href: "/admin/documents", label: "Documents", icon: FileText },
      { href: "/admin/email", label: "Email", icon: Mail },
      { href: "/admin/notifications", label: "Notifications", icon: Bell },
      { href: "/admin/contacts", label: "Contacts", icon: Users, playaos: { linkOut: "/admin/contacts" } },
    ],
  },
  {
    title: "Activities",
    items: [
      { href: "/admin/meetings", label: "Meetings", icon: Calendar },
      { href: "/admin/calendar", label: "Calendar", icon: Calendar, playaos: { linkOut: "/admin/calendar" } },
    ],
  },
  {
    title: "Reports",
    items: [
      { href: "/admin/reports", label: "Reports", icon: BarChart3 },
      { href: "/admin/reports/engagement", label: "Engagement", icon: Users },
      { href: "/admin/reports/readiness", label: "Readiness", icon: ClipboardCheck },
      { href: "/admin/headcounts", label: "Headcounts", icon: BarChart3 },
      { href: "/admin/headcounts/tshirts", label: "T-Shirts", icon: Shirt },
      { href: "/admin/headcounts/arrivals", label: "Arrivals", icon: CalendarDays },
      { href: "/admin/headcounts/dietary", label: "Dietary", icon: UtensilsCrossed },
    ],
  },
  {
    title: "Bookkeeping",
    items: [
      { href: "/admin/bookkeeping/active-year", label: "Active Year", icon: BookOpen },
      { href: "/admin/bookkeeping/archive", label: "Year Archive", icon: Archive },
      { href: "/admin/bookkeeping/exports", label: "Exports", icon: Download },
    ],
  },
  {
    title: "Content",
    items: [{ href: "/admin/studio", label: "Sanity Studio", icon: Palette }],
  },
];

export const settingsItems: SettingsItem[] = [
  { href: "/admin/settings/fees", label: "RV Fees", requiredRoles: ["finance"] },
  { href: "/admin/settings/givebutter-widgets", label: "Givebutter Widgets", requiredRoles: ["finance"] },
  { href: "/admin/settings/dates", label: "Important Dates" },
  { href: "/admin/settings/notifications", label: "Notification Preferences" },
  { href: "/admin/settings/scheduling", label: "Interview Scheduling" },
  { href: "/admin/settings/integrations", label: "Integrations", playaos: { linkOut: "/admin/settings/integrations" } },
  { href: "/admin/settings/theme", label: "Theme" },
];

/** All nav items flattened with their section name — for use by the command palette. */
export const allNavItems: NavItemFlat[] = navSections.flatMap((section) =>
  section.items.map((item) => ({ ...item, section: section.title ?? "General" })),
);

export function sectionContainsPath(section: NavSection, pathname: string): boolean {
  return section.items.some((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}

/** Prefer the longest matching href so nested routes (e.g. /admin/members/photos) don't also highlight the parent. */
export function isNavItemActive(pathname: string, href: string, siblingHrefs: string[]): boolean {
  if (pathname === href) return true;
  if (!pathname.startsWith(`${href}/`)) return false;
  return !siblingHrefs.some((other) => other !== href && (pathname === other || pathname.startsWith(`${other}/`)));
}
