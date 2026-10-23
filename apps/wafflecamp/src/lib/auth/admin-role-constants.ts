/**
 * Admin role strings and profile parsing — no Node-only / server-only imports.
 * Safe to import from Edge middleware.
 */

export const ADMIN_ROLES = ["super_admin", "finance", "operations", "membership", "scholarship"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/**
 * Extract admin_roles from a Supabase profile result, safely handling null/unknown types.
 */
export function getAdminRolesFromProfile(profile: { admin_roles: unknown } | null): AdminRole[] {
  const raw = profile?.admin_roles;
  if (!Array.isArray(raw)) return [];
  return raw.filter((role): role is AdminRole => (ADMIN_ROLES as readonly string[]).includes(role));
}
