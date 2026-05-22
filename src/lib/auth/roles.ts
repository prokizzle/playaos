import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

const KNOWN_ADMIN_ROLES = new Set<AdminRole>(["finance", "operations", "membership", "scholarship"]);

function normalizeAdminRoles(raw: unknown): AdminRole[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((r): r is string => typeof r === "string")
    .map((r) => r.trim())
    .filter((r): r is AdminRole => KNOWN_ADMIN_ROLES.has(r as AdminRole));
}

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
    return ["finance", "operations", "membership", "scholarship"];
  }

  const adminRoles = normalizeAdminRoles(profile.adminRoles);

  if (adminRoles.length === 0 && (profile.role === "admin" || profile.role === "super_admin")) {
    return ["finance", "operations", "membership", "scholarship"];
  }

  return adminRoles;
}

/**
 * Require finance role or redirect
 */
export async function requireFinanceRole(): Promise<boolean> {
  return hasAdminRole("finance");
}
