import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "./clerk";

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

const KNOWN_ADMIN_ROLES = new Set<AdminRole>(["finance", "operations", "membership", "scholarship"]);

function normalizeAdminRoles(raw: unknown): AdminRole[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((r): r is string => typeof r === "string")
    .map((r) => r.trim())
    .filter((r): r is AdminRole => KNOWN_ADMIN_ROLES.has(r as AdminRole));
}

/** Check if the current user has a specific admin sub-role. */
export async function hasAdminRole(role: AdminRole): Promise<boolean> {
  const { clerkUserId, orgId } = await requireOrgContext();
  if (!clerkUserId) return false;

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, clerkUserId), eq(profiles.orgId, orgId)),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });

  if (!profile) return false;

  if (profile.role === "super_admin" || profile.isDeveloper === true) return true;

  // Normalize: trim + allowlist filter. Legacy `['']` defaults and arbitrary
  // junk values both fall through to the no-tags branch, which then falls
  // back to admin/super_admin bit so full admins keep access.
  const adminRoles = normalizeAdminRoles(profile.adminRoles);

  if (adminRoles.length === 0) {
    return profile.role === "admin" || profile.role === "super_admin";
  }

  return adminRoles.includes(role);
}
