import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema/profiles";
import { eq } from "drizzle-orm";

import { requireOrgContext } from "./context";

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

const KNOWN_ADMIN_ROLES = new Set<AdminRole>(["finance", "operations", "membership", "scholarship"]);

export function normalizeAdminRoles(raw: unknown): AdminRole[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((r): r is string => typeof r === "string")
    .map((r) => r.trim())
    .filter((r): r is AdminRole => KNOWN_ADMIN_ROLES.has(r as AdminRole));
}

export type AdminRoleProfile = {
  role: string | null;
  adminRoles: unknown;
  isDeveloper?: boolean | null;
};

/** Check admin sub-role against a pre-fetched profile (no extra auth/DB round-trip). */
export function profileHasAdminRole(profile: AdminRoleProfile, role: AdminRole): boolean {
  if (profile.role === "super_admin" || profile.isDeveloper === true) return true;

  const adminRoles = normalizeAdminRoles(profile.adminRoles);

  if (adminRoles.length === 0) {
    return profile.role === "admin" || profile.role === "super_admin";
  }

  return adminRoles.includes(role);
}

/** Require an explicit sub-role entry; plain admins without sub-roles do not pass. */
export function profileHasExplicitAdminRole(profile: AdminRoleProfile, role: AdminRole): boolean {
  if (profile.role === "super_admin" || profile.isDeveloper === true) return true;
  return normalizeAdminRoles(profile.adminRoles).includes(role);
}

/** Check if the current user has a specific admin sub-role. */
export async function hasAdminRole(role: AdminRole): Promise<boolean> {
  const { profileId } = await requireOrgContext();

  const profile = await dbAdmin.query.profiles.findFirst({
    where: eq(profiles.id, profileId),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });

  if (!profile) return false;

  return profileHasAdminRole(profile, role);
}
