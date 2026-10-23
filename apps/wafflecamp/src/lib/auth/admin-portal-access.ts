import { isAdminLevelRole } from "@/lib/queries/profiles";

import { getAdminRolesFromProfile } from "./admin-role-constants";

export interface AdminPortalProfileFields {
  role: string | null;
  admin_roles: unknown;
  is_developer?: boolean | null;
}

/** Whether this profile can access the admin portal / manage admin notification prefs. Edge-safe (no server client). */
export function profileHasAdminPortalAccess(profile: AdminPortalProfileFields | null | undefined): boolean {
  if (!profile) return false;
  if (profile.is_developer === true) return true;
  if (isAdminLevelRole(profile.role)) return true;
  return getAdminRolesFromProfile(profile).length > 0;
}
