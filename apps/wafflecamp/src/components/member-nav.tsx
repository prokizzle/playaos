"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  Bike,
  Box,
  Calendar,
  CalendarCheck,
  CalendarDays,
  CreditCard,
  ExternalLink,
  FileText,
  Flame,
  Home,
  LayoutDashboard,
  Link as LinkIcon,
  Package,
  Settings,
  ShoppingCart,
  Store,
  User,
  Users,
} from "lucide-react";

import { useShellHref } from "@/components/member/shell-scope";
import { getCampListUrl } from "@/lib/camp-list/config";
import { type DispositionedNavItem, navForBackend } from "@/lib/playaos/nav";
import { cn } from "@/lib/utils";

interface MemberNavItem extends DispositionedNavItem {
  label: string;
  icon: typeof Home;
}

/**
 * `playaos` marks ADR-103 link-out / hide entries; they apply only when `portalOrigin` is set.
 * The Camp List link appears only when `NEXT_PUBLIC_CAMP_LIST_URL` is configured.
 */
const buildNavItems = (campListUrl: string | null): MemberNavItem[] => [
  { href: "/member/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/member/important-dates", label: "Important Dates", icon: CalendarDays },
  { href: "/member/profile", label: "Profile", icon: User },
  {
    href: "/member/payments",
    label: "Payments",
    icon: CreditCard,
  },
  { href: "/member/shelter", label: "Shelter", icon: Home },
  { href: "/member/bikes", label: "Bike Rentals", icon: Bike },
  { href: "/member/shifts", label: "Shifts", icon: Calendar },
  { href: "/member/meetings", label: "Meetings", icon: CalendarCheck },
  { href: "/member/documents", label: "Documents", icon: FileText },
  { href: "/member/packing", label: "Packing List", icon: Package },
  { href: "/member/shopping", label: "Shopping List", icon: ShoppingCart },
  { href: "/member/pack-organizer", label: "Pack Organizer", icon: Box, playaos: "hide" },
  ...(campListUrl ? [{ href: campListUrl, label: "Camp List", icon: Store, external: true }] : []),
  { href: "/member/referrals", label: "Referrals", icon: LinkIcon },
  { href: "/member/directory", label: "Directory", icon: Users },
  { href: "/member/playa", label: "Playa Resources", icon: Flame },
  { href: "/member/settings", label: "Settings", icon: Settings },
];

interface MemberNavProps {
  /** PlayaOS portal origin under `PLAYAOS_BACKEND=playaos`; omitted/null on legacy. */
  portalOrigin?: string | null;
}

export function MemberNav({ portalOrigin = null }: MemberNavProps) {
  const pathname = usePathname();
  // Links from a shell rendered for an event carry it, so the next page is read for that event (#2509 review).
  const shellHref = useShellHref();

  return (
    <nav className="flex flex-col gap-1">
      {navForBackend(buildNavItems(getCampListUrl()), portalOrigin).map((item) => {
        const Icon = item.icon;
        const isActive = !item.external && pathname === item.href;
        const className = cn(
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
          isActive
            ? "bg-primary text-primary-content"
            : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
        );

        if (item.external) {
          return (
            <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer" className={className}>
              <Icon className="h-4 w-4" />
              {item.label}
              <ExternalLink className="ml-auto h-3 w-3 opacity-50" />
            </a>
          );
        }

        return (
          <Link key={item.href} href={shellHref(item.href)} className={className}>
            <Icon className="h-4 w-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
