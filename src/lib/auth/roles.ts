import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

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

  // Check specific role in admin_roles array
  if (!profile.adminRoles) {
    return profile.role === "admin" || profile.role === "super_admin";
  }

  return (profile.adminRoles as string[]).includes(role);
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
    return ["finance", "operations", "membership", "scholarship"];
  }

  if (!profile.adminRoles && (profile.role === "admin" || profile.role === "super_admin")) {
    return ["finance", "operations", "membership", "scholarship"];
  }

  return (profile.adminRoles as AdminRole[]) ?? [];
}

/**
 * Require finance role or redirect
 */
export async function requireFinanceRole(): Promise<boolean> {
  return hasAdminRole("finance");
}
