/**
 * Which profile statuses count as an active member of an org. Only `approved`
 * and `active` profiles are live memberships; `registered`, `pending`,
 * `inactive`, `rejected` and the rest are not. Admin-role profiles use the same
 * set: an admin is an active admin only while their profile is approved or
 * active.
 *
 * Pure (no DB client import), so narrow consumers such as middleware can use it
 * through the `@playa-os/db/profile-status` subpath.
 */
export const ACTIVE_PROFILE_STATUSES = ["approved", "active"] as const;

/** True when a profile with this status is an active member of its org. */
export function isActiveProfileStatus(status: string): boolean {
  return (ACTIVE_PROFILE_STATUSES as readonly string[]).includes(status);
}

/**
 * True when an admin-role profile with this status is an active admin. Uses
 * the same status set as {@link isActiveProfileStatus}; callers check the role
 * separately.
 */
export function isActiveAdminProfileStatus(status: string): boolean {
  return (ACTIVE_PROFILE_STATUSES as readonly string[]).includes(status);
}
