/**
 * Role union type — all valid profile roles in the system.
 */
export type Role = "super_admin" | "admin" | "member" | "applicant";

/**
 * Roles that grant admin-level access.
 */
export const ADMIN_ROLES: readonly Role[] = ["super_admin", "admin"] as const;
