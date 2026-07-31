/**
 * Role union type — all valid profile roles in the system.
 * Prefer importing from `@playa-os/shared/types` (not the package barrel) so
 * consumers do not load AppConfig feature-flag clients (ADR-065).
 */
export type Role = "super_admin" | "admin" | "member" | "applicant";

/**
 * Roles that grant admin-level access.
 */
export const ADMIN_ROLES = ["super_admin", "admin"] as const satisfies readonly Role[];

/** True when `role` is admin or super_admin. Canonical check — prefer over inline string compares. */
export function isAdminRole(role: string | null | undefined): role is (typeof ADMIN_ROLES)[number] {
  return role != null && (ADMIN_ROLES as readonly string[]).includes(role);
}
