import { type AdminRole, ALL_ADMIN_ROLES, normalizeAdminRoles } from "@playa-os/auth";
import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

// Re-export the type so existing imports `import type { AdminRole } from "@/lib/auth/roles"`
// keep working. Future PR can flip call sites to import direct from @playa-os/auth.
export type { AdminRole };

/**
 * Check if the current user has a specific admin role
 */
export async function hasAdminRole(role: AdminRole): Promise<boolean> {
  const { clerkUserId, orgId } = await requireOrgContext();
  if (!clerkUserId) return false;

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, clerkUserId), eq(profiles.orgId, orgId)),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });

  if (!profile) return false;

  // Super admins and developers have all roles
  if (profile.role === "super_admin" || profile.isDeveloper === true) return true;

  // Normalize: trim + allowlist filter. Treats legacy `['']` and arbitrary
  // junk values as "no tags", which falls back to the admin role bit below.
  const adminRoles = normalizeAdminRoles(profile.adminRoles);

  if (adminRoles.length === 0) {
    return profile.role === "admin" || profile.role === "super_admin";
  }

  return adminRoles.includes(role);
}

/**
 * Get all admin roles for the current user
 */
export async function getAdminRoles(): Promise<AdminRole[]> {
  const { clerkUserId, orgId } = await requireOrgContext();
  if (!clerkUserId) return [];

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, clerkUserId), eq(profiles.orgId, orgId)),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });

  if (!profile) return [];

  if (profile.role === "super_admin" || profile.isDeveloper === true) {
    return [...ALL_ADMIN_ROLES];
  }

  const adminRoles = normalizeAdminRoles(profile.adminRoles);

  if (adminRoles.length === 0 && (profile.role === "admin" || profile.role === "super_admin")) {
    return [...ALL_ADMIN_ROLES];
  }

  return adminRoles;
}

/**
 * Require finance role or redirect
 */
export async function requireFinanceRole(): Promise<boolean> {
  return hasAdminRole("finance");
}
