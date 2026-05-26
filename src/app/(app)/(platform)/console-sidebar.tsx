"use client";

import { useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { CreditCard, HelpCircle, Home, Menu, Settings, Tent, Users, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { ConsoleUserButton } from "./console-user-button";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/orgs", label: "Camps", icon: Tent },
  { href: "/billing", label: "Billing", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/team", label: "Team", icon: Users },
] as const;

interface ConsoleSidebarProps {
  userName: string | null;
  userEmail: string;
}

export function ConsoleSidebar({ userName, userEmail }: ConsoleSidebarProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navContent = (
    <nav className="flex flex-col gap-1 p-4" aria-label="Console navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 font-medium text-sm transition-colors",
              isActive
                ? "bg-primary/10 text-primary"
                : "text-base-content/70 hover:bg-base-200 hover:text-base-content",
            )}
          >
            <Icon className="h-5 w-5 shrink-0" />
            {item.label}
          </Link>
        );
      })}
      <div className="my-2 border-base-300 border-t" />
      <a
        href="https://docs.playaos.app"
        target="_blank"
        rel="noopener noreferrer"
        className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 font-medium text-base-content/70 text-sm hover:bg-base-200 hover:text-base-content"
      >
        <HelpCircle className="h-5 w-5 shrink-0" />
        Help & Docs
      </a>
    </nav>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:border-base-300 md:border-r md:bg-base-100">
        <div className="flex h-16 items-center border-base-300 border-b px-6">
          <Link href="/dashboard" className="cursor-pointer font-bold text-lg">
            Playa OS
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto">{navContent}</div>
      </aside>

      {/* Mobile header + drawer */}
      <div className="sticky top-0 z-50 flex items-center justify-between border-base-300 border-b bg-base-100 px-4 py-3 md:hidden">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="btn-square cursor-pointer"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <span className="font-bold">Playa OS</span>
        </div>
        <ConsoleUserButton name={userName} email={userEmail} />
      </div>

      {/* Mobile overlay */}
      {mobileOpen && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-50 cursor-pointer bg-neutral/40"
            onClick={() => setMobileOpen(false)}
            onKeyDown={(e) => e.key === "Escape" && setMobileOpen(false)}
            aria-label="Close navigation"
          />
          <div className="fixed inset-y-0 left-0 z-50 w-72 bg-base-100 shadow-xl">
            <div className="flex h-16 items-center justify-between border-base-300 border-b px-6">
              <span className="font-bold text-lg">Playa OS</span>
              <Button
                variant="ghost"
                size="sm"
                className="btn-square cursor-pointer"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            {navContent}
          </div>
        </>
      )}
    </>
  );
}
