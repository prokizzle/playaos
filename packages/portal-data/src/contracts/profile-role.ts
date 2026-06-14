/**
 * Profile Role Contract
 *
 * The assignable account roles for a member profile. Distinct from admin
 * sub-roles (finance / operations / membership / scholarship), which live in
 * `@playa-os/portal-auth` and gate individual admin features.
 *
 * `member` < `admin` < `super_admin`. The member plan cap counts every
 * approved/active profile regardless of role, so admins/super_admins consume a
 * member slot too; they additionally consume an admin-cap slot.
 */

/** Roles an admin can assign to a profile (excludes `applicant`, the pre-membership state). */
export const PROFILE_ROLES = ["member", "admin", "super_admin"] as const;

export type ProfileRole = (typeof PROFILE_ROLES)[number];
const PROFILE_ROLE_SET = new Set<string>(PROFILE_ROLES);

/** Roles that hold admin privileges (and consume an admin plan-cap slot). */
export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "super_admin";
}

/** True when `role` is one an admin may assign. Non-throwing; for validating untrusted input. */
export function isValidProfileRole(role: string): role is ProfileRole {
  return PROFILE_ROLE_SET.has(role);
}
