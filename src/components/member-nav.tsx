"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  Calendar,
  CalendarCheck,
  CreditCard,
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

import { cn } from "@/lib/utils";

const navItems: { href: string; label: string; icon: typeof Home; external?: boolean }[] = [
  { href: "/member/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/member/profile", label: "Profile", icon: User },
  { href: "/member/payments", label: "Payments", icon: CreditCard },
  { href: "/member/shelter", label: "Shelter", icon: Home },
  { href: "/member/shifts", label: "Shifts", icon: Calendar },
  { href: "/member/meetings", label: "Meetings", icon: CalendarCheck },
  { href: "/member/documents", label: "Documents", icon: FileText },
  { href: "/member/packing", label: "Packing List", icon: Package },
  { href: process.env.NEXT_PUBLIC_MARKETPLACE_URL || "#", label: "Marketplace", icon: Store, external: true },
  { href: "/member/referrals", label: "Referrals", icon: LinkIcon },
  { href: "/member/directory", label: "Directory", icon: Users },
  { href: "/member/playa", label: "Playa Resources", icon: Flame },
  { href: "/member/settings", label: "Settings", icon: Settings },
];

export function MemberNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-col gap-1">
      {navItems.map((item) => {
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
    </nav>
  );
}
