"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { EffectiveEventFeatures } from "@playa-os/portal-data/org/event-feature-routes";
import {
  featureKeyForPath,
  isFeatureEnabled,
  type MemberFeatureAccess,
} from "@playa-os/portal-data/settings/member-features";
import { closeMobileDrawer, SidebarNav, type SidebarNavSection } from "@playaos/ui-kit";
import {
  Bell,
  Bike,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  CreditCard,
  DollarSign,
  FileText,
  Flame,
  Home,
  LayoutDashboard,
  Link as LinkIcon,
  ListChecks,
  Package,
  Receipt,
  Settings,
  Store,
  Ticket,
  User,
  Users,
} from "lucide-react";

import { filterNavByEventFeatures } from "./event-feature-nav";

/**
 * Marketplace is an external URL surfaced only when configured. Built into the
 * Resources section's items array so an unset env flag simply omits it.
 */
const marketplaceUrl = process.env.NEXT_PUBLIC_MARKETPLACE_URL;

const navSections: SidebarNavSection[] = [
  {
    // Top-level (no title) — flat group.
    items: [
      { href: "/member/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/member/notifications", label: "Notifications", icon: Bell },
      // Event registration is core to every org, so it maps to no member feature and is never hidden.
      { href: "/member/events", label: "Events", icon: Ticket },
    ],
  },
  {
    title: "Camp",
    items: [
      { href: "/member/profile", label: "Profile", icon: User },
      { href: "/member/group", label: "My Group", icon: Users },
      { href: "/member/shelter", label: "Shelter", icon: Home },
      { href: "/member/shifts", label: "Shifts", icon: Calendar },
      { href: "/member/meetings", label: "Meetings", icon: CalendarCheck },
      { href: "/member/commitments", label: "Commitments", icon: ListChecks },
      { href: "/member/documents", label: "Documents", icon: FileText },
      { href: "/member/important-dates", label: "Important Dates", icon: CalendarDays },
    ],
  },
  {
    title: "Payments",
    items: [
      { href: "/member/payments", label: "Payments", icon: CreditCard },
      { href: "/member/pay-dues", label: "Pay Dues", icon: DollarSign },
      { href: "/member/pay-rv-fees", label: "Pay RV Fees", icon: Receipt },
    ],
  },
  {
    title: "Resources",
    items: [
      { href: "/member/packing", label: "Packing List", icon: Package },
      { href: "/member/checklist", label: "Checklist", icon: ClipboardList },
      { href: "/member/referrals", label: "Referrals", icon: LinkIcon },
      { href: "/member/directory", label: "Directory", icon: Users },
      { href: "/member/playa", label: "Playa Resources", icon: Flame },
      { href: "/member/bikes", label: "Bikes", icon: Bike },
      { href: "/member/marketplace", label: "Camp Marketplace", icon: Store },
      ...(marketplaceUrl ? [{ href: marketplaceUrl, label: "Marketplace", icon: Store, external: true }] : []),
    ],
  },
  {
    // Settings — separated from the rest by a top border.
    separated: true,
    items: [{ href: "/member/settings", label: "Settings", icon: Settings }],
  },
];

/**
 * Hide nav items for features an admin disabled. Items map to a feature key by
 * route (external links — only Marketplace — map via the "marketplace" key).
 * Items with no feature key (Dashboard, Profile, Settings) always render. Empty
 * sections are dropped so no orphan headings remain.
 */
function visibleSections(
  access: MemberFeatureAccess,
  inGroup: boolean,
  unreadNotifications: number,
): SidebarNavSection[] {
  return navSections
    .map((section) => ({
      ...section,
      // Unread badge on the inbox link (PLA-984). Attached here rather than in the static
      // navSections list because the count is per-request.
      items: section.items
        .map((item) => (item.href === "/member/notifications" ? { ...item, badgeCount: unreadNotifications } : item))
        .filter((item) => {
          // "My group" is leader-only — every other member would land on an empty state (PLA-970).
          // Shown to leaders AND to managed members: a managed member needs to see who
          // leads them and how to leave (PLA-976).
          if (item.href === "/member/group") return inGroup;
          const key = item.external ? "marketplace" : featureKeyForPath(item.href);
          return key ? isFeatureEnabled(access, key) : true;
        }),
    }))
    .filter((section) => section.items.length > 0);
}

export function MemberNav({
  access = {},
  eventFeatures,
  inGroup = false,
  unreadNotifications = 0,
}: {
  access?: MemberFeatureAccess;
  /** Capabilities of the org and selected event; items for disabled ones are hidden. */
  eventFeatures?: EffectiveEventFeatures;
  inGroup?: boolean;
  unreadNotifications?: number;
}) {
  const pathname = usePathname();

  return (
    <SidebarNav
      sections={filterNavByEventFeatures(visibleSections(access, inGroup, unreadNotifications), eventFeatures)}
      currentPath={pathname}
      linkComponent={Link}
      onNavigate={closeMobileDrawer}
      accordion={false}
    />
  );
}
