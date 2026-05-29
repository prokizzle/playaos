"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { closeMobileDrawer, SidebarNav } from "@playaos/ui-kit";

import { adminNavSections } from "./admin-nav-data";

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
}

/**
 * Role-aware portal admin nav built on the kit `SidebarNav`. POLICY (which
 * items a given user may see) is resolved server-side in `admin/layout.tsx`
 * and passed in as serializable role props; STRUCTURE/rendering lives in the
 * kit primitive. There is no client CASL ability context in the portal, so the
 * built-in `userRoles` + `isSuperuser` string-gate is the access source (v1).
 */
export function AdminNav({ adminRoles, isFullAdmin }: AdminNavProps) {
  const pathname = usePathname();

  return (
    <SidebarNav
      sections={adminNavSections}
      currentPath={pathname}
      linkComponent={Link}
      onNavigate={closeMobileDrawer}
      userRoles={adminRoles}
      isSuperuser={isFullAdmin}
    />
  );
}
