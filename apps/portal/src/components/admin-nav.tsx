"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { EffectiveEventFeatures } from "@playa-os/portal-data/org/event-feature-routes";
import { closeMobileDrawer, SidebarNav } from "@playaos/ui-kit";

import { adminNavSections } from "./admin-nav-data";
import { filterNavByEventFeatures } from "./event-feature-nav";

interface AdminNavProps {
  /**
   * The user's admin sub-roles (`profile.adminRoles`): finance / operations /
   * membership / scholarship. An item with `requiredRoles` is shown when the
   * user holds one of them. Ignored when `isFullAdmin` is true.
   */
  adminRoles: string[];
  /**
   * True for super_admin / admin / isDeveloper — sees every item regardless of
   * its `requiredRoles`. Maps to `SidebarNav`'s `isSuperuser`.
   */
  isFullAdmin: boolean;
  /** Capabilities of the org and selected event; items for disabled ones are hidden. */
  eventFeatures?: EffectiveEventFeatures;
}

/**
 * Role-aware portal admin nav built on the kit `SidebarNav`. POLICY (which
 * items a given user may see) is resolved server-side in `admin/layout.tsx`
 * and passed in as serializable role props; STRUCTURE/rendering lives in the
 * kit primitive. There is no client CASL ability context in the portal, so the
 * built-in `userRoles` + `isSuperuser` string-gate is the access source (v1).
 */
export function AdminNav({ adminRoles, isFullAdmin, eventFeatures }: AdminNavProps) {
  const pathname = usePathname();

  return (
    <SidebarNav
      sections={filterNavByEventFeatures(adminNavSections, eventFeatures)}
      currentPath={pathname}
      linkComponent={Link}
      onNavigate={closeMobileDrawer}
      userRoles={adminRoles}
      isSuperuser={isFullAdmin}
    />
  );
}
