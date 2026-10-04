"use client";

import { useEffect, useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { closeMobileDrawer, SidebarNav, type SidebarNavSection } from "@playaos/ui-kit";
import {
  ArrowLeft,
  Building2,
  Import,
  KeyRound,
  LayoutDashboard,
  Plug,
  ScrollText,
  Settings,
  Users,
} from "lucide-react";

import { getPlatformOrgName } from "./platform-nav-actions";

const GLOBAL_SECTIONS: SidebarNavSection[] = [
  {
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard, exact: true },
      { href: "/orgs", label: "Organizations", icon: Building2 },
      // No global /settings link: the platform account/session page was an all-TODO
      // placeholder with no function (impeccable critique P2). Per-org settings live
      // under `/orgs/[orgId]/settings`; re-add a global item when that surface is real.
    ],
  },
];

/** Org-scoped sections, relative to the active org's base path. */
function orgSections(base: string): SidebarNavSection[] {
  return [
    {
      items: [
        { href: base, label: "Dashboard", icon: LayoutDashboard, exact: true },
        { href: `${base}/admins`, label: "Admins", icon: Users },
        { href: `${base}/settings`, label: "Settings", icon: Settings },
        { href: `${base}/integrations`, label: "Integrations", icon: Plug },
        { href: `${base}/developer`, label: "Developer", icon: KeyRound },
        { href: `${base}/migration`, label: "Migration", icon: Import },
        { href: `${base}/audit`, label: "Audit", icon: ScrollText },
      ],
    },
  ];
}

/** Extract the active org id from `/orgs/<id>(/...)`. `/orgs` and `/orgs/new` are not org-scoped. */
function activeOrgId(pathname: string): string | null {
  const match = pathname.match(/^\/orgs\/([^/]+)(?:\/|$)/);
  if (!match) return null;
  const id = match[1];
  return id === "new" ? null : id;
}

/**
 * Platform sidebar nav (passed to AdminShellLayout's `navSlot`). Contextual swap:
 * global items normally; org-scoped items when inside `/orgs/[orgId]/*`, with a
 * back link to the organizations list and an "Organization" header label.
 */
export function PlatformNav() {
  const pathname = usePathname();
  const orgId = activeOrgId(pathname);
  const [orgName, setOrgName] = useState<string | null>(null);

  useEffect(() => {
    // Reset first so switching orgs shows the generic fallback, not the previous org's
    // name, while the new fetch is in flight.
    setOrgName(null);
    if (!orgId) {
      return;
    }
    let cancelled = false;
    getPlatformOrgName(orgId)
      .then((name) => {
        if (!cancelled) setOrgName(name);
      })
      .catch(() => {
        if (!cancelled) setOrgName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (!orgId) {
    return (
      <SidebarNav
        sections={GLOBAL_SECTIONS}
        currentPath={pathname}
        linkComponent={Link}
        onNavigate={closeMobileDrawer}
      />
    );
  }

  const base = `/orgs/${orgId}`;
  return (
    <SidebarNav
      sections={orgSections(base)}
      currentPath={pathname}
      linkComponent={Link}
      onNavigate={closeMobileDrawer}
      header={
        <>
          <Link
            href="/orgs"
            onClick={closeMobileDrawer}
            className="mb-3 flex items-center gap-2 px-3 py-1 text-base-content/60 text-sm hover:text-base-content"
          >
            <ArrowLeft className="h-4 w-4" />
            All organizations
          </Link>
          <div
            className="mb-1 truncate px-3 py-1 font-semibold text-base-content/70 text-sm"
            title={orgName ?? undefined}
          >
            {orgName ?? "Organization"}
          </div>
        </>
      }
    />
  );
}
