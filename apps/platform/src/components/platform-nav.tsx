"use client";

import type { ComponentType } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ArrowLeft, Building2, KeyRound, LayoutDashboard, Plug, ScrollText, Settings, Users } from "lucide-react";

interface NavLink {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Active only on an exact path match (e.g. the org dashboard root). */
  exact?: boolean;
}

const GLOBAL_LINKS: NavLink[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/orgs", label: "Organizations", icon: Building2 },
  { href: "/settings", label: "Settings", icon: Settings, exact: true },
];

/** Org-scoped links, relative to the active org's base path. */
function orgLinks(base: string): NavLink[] {
  return [
    { href: base, label: "Dashboard", icon: LayoutDashboard, exact: true },
    { href: `${base}/admins`, label: "Admins", icon: Users },
    { href: `${base}/settings`, label: "Settings", icon: Settings },
    { href: `${base}/integrations`, label: "Integrations", icon: Plug },
    { href: `${base}/developer`, label: "Developer", icon: KeyRound },
    { href: `${base}/audit`, label: "Audit", icon: ScrollText },
  ];
}

/** Extract the active org id from `/orgs/<id>(/...)`. `/orgs` and `/orgs/new` are not org-scoped. */
function activeOrgId(pathname: string): string | null {
  const match = pathname.match(/^\/orgs\/([^/]+)(?:\/|$)/);
  if (!match) return null;
  const id = match[1];
  return id === "new" ? null : id;
}

function linkClass(active: boolean): string {
  return [
    "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
    active ? "bg-primary text-primary-content" : "text-base-content/60 hover:bg-base-200 hover:text-base-content",
  ].join(" ");
}

/**
 * Close the mobile sidebar after a nav click. AdminShellLayout renders a single
 * DaisyUI drawer-toggle checkbox whose id is generated via `useId()` and isn't
 * passed to `navSlot`, so (unlike the kit's default `DrawerLink`) we can't target
 * it by id — uncheck the one `input.drawer-toggle` instead. No-op on desktop
 * (`md:drawer-open`) where the checkbox doesn't control visibility.
 */
function closeMobileDrawer() {
  if (typeof document === "undefined") return;
  const toggle = document.querySelector<HTMLInputElement>("input.drawer-toggle");
  if (toggle) toggle.checked = false;
}

function NavLinks({ links, pathname }: { links: NavLink[]; pathname: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      {links.map((item) => {
        const Icon = item.icon;
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} className={linkClass(active)} onClick={closeMobileDrawer}>
            <Icon className="h-4 w-4" />
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

/**
 * Platform sidebar nav (passed to AdminShellLayout's `navSlot`). Contextual swap:
 * global items normally; org-scoped items when inside `/orgs/[orgId]/*`, with a
 * back link to the organizations list.
 */
export function PlatformNav() {
  const pathname = usePathname();
  const orgId = activeOrgId(pathname);

  if (!orgId) {
    return (
      <nav aria-label="Platform navigation">
        <NavLinks links={GLOBAL_LINKS} pathname={pathname} />
      </nav>
    );
  }

  const base = `/orgs/${orgId}`;
  return (
    <nav aria-label="Organization navigation" className="flex flex-col">
      <Link
        href="/orgs"
        onClick={closeMobileDrawer}
        className="mb-3 flex items-center gap-2 px-3 py-1 text-base-content/60 text-sm hover:text-base-content"
      >
        <ArrowLeft className="h-4 w-4" />
        All organizations
      </Link>
      <div className="mb-1 px-3 py-1 font-medium text-base-content/40 text-xs uppercase tracking-wider">
        Organization
      </div>
      <NavLinks links={orgLinks(base)} pathname={pathname} />
    </nav>
  );
}
