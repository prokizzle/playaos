"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@playa-os/portal-ui/lib/utils";
import {
  Calendar,
  CalendarCheck,
  CreditCard,
  DollarSign,
  ExternalLink,
  FileText,
  Flame,
  Home,
  LayoutDashboard,
  Link as LinkIcon,
  Package,
  Settings,
  Store,
  User,
  Users,
} from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  external?: boolean;
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

const navSections: NavSection[] = [
  {
    // Top-level (no header)
    items: [{ href: "/member/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Camp",
    items: [
      { href: "/member/profile", label: "Profile", icon: User },
      { href: "/member/shelter", label: "Shelter", icon: Home },
      { href: "/member/shifts", label: "Shifts", icon: Calendar },
      { href: "/member/meetings", label: "Meetings", icon: CalendarCheck },
      { href: "/member/documents", label: "Documents", icon: FileText },
    ],
  },
  {
    title: "Payments",
    items: [
      { href: "/member/payments", label: "Payments", icon: CreditCard },
      { href: "/member/pay-dues", label: "Pay Dues", icon: DollarSign },
    ],
  },
  {
    title: "Resources",
    items: [
      { href: "/member/packing", label: "Packing List", icon: Package },
      { href: "/member/referrals", label: "Referrals", icon: LinkIcon },
      { href: "/member/directory", label: "Directory", icon: Users },
      { href: "/member/playa", label: "Playa Resources", icon: Flame },
      ...(process.env.NEXT_PUBLIC_MARKETPLACE_URL
        ? [
            {
              href: process.env.NEXT_PUBLIC_MARKETPLACE_URL,
              label: "Marketplace",
              icon: Store,
              external: true,
            },
          ]
        : []),
    ],
  },
];

export function MemberNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-col">
      {navSections.map((section, sectionIndex) => (
        <div key={section.title ?? "top"} className={sectionIndex > 0 ? "mt-4" : ""}>
          {section.title && (
            <div className="mb-1 px-3 py-1 font-medium text-base-content/40 text-xs uppercase tracking-wider">
              {section.title}
            </div>
          )}

          <div className="flex flex-col gap-0.5">
            {section.items.map((item) => {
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
                <Link key={item.href} href={item.href} className={className}>
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}

      {/* Settings — separated by border */}
      <div className="mt-4 border-t pt-4">
        <div className="flex flex-col gap-0.5">
          <Link
            href="/member/settings"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              pathname === "/member/settings"
                ? "bg-primary text-primary-content"
                : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
            )}
          >
            <Settings className="h-4 w-4" />
            Settings
          </Link>
        </div>
      </div>
    </nav>
  );
}
