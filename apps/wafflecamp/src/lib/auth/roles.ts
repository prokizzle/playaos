import type { SupabaseClient } from "@supabase/supabase-js";

import { getCurrentMember } from "@/lib/playaos/current-member";
import { resolveBackend } from "@/lib/playaos/flag";
import { getProfileById } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

import { ADMIN_ROLES, type AdminRole, getAbility, getAdminRolesFromProfile, isSuperAdmin } from "./abilities";
import type { AdminPortalProfileFields } from "./admin-portal-access";
import { profileHasAdminPortalAccess } from "./admin-portal-access";

export type { AdminRole } from "./abilities";
export type { AdminPortalProfileFields } from "./admin-portal-access";
export { ADMIN_ROLES, getAbility, getAdminRolesFromProfile, isSuperAdmin, profileHasAdminPortalAccess };

/** Server-side check using a Supabase client (user or service). */
export async function hasAdminPortalAccess(supabase: SupabaseClient<Database>, userId: string): Promise<boolean> {
  const { data, error } = await getProfileById(supabase, userId, "role, admin_roles, is_developer");
  if (error || !data) return false;
  return profileHasAdminPortalAccess(data as AdminPortalProfileFields);
}

/**
 * Check if the current user has a specific admin role.
 * super_admin in admin_roles grants all roles.
 */
export async function hasAdminRole(role: AdminRole): Promise<boolean> {
  if (resolveBackend("session") === "playaos") {
    const member = await getCurrentMember();
    return !!member && (isSuperAdmin(member.adminRoles, member.isDeveloper) || member.adminRoles.includes(role));
  }
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return false;

  const { data } = await getProfileById(supabase, user.id, "role, admin_roles, is_developer");

  if (!data) return false;

  const profile = data as { role: string | null; admin_roles: string[] | null; is_developer?: boolean };

  // Super admins and developers have all roles
  if (isSuperAdmin(profile.admin_roles ?? [], profile.is_developer === true)) return true;

  // Check if the user has the specific role in admin_roles array
  if (!profile.admin_roles) return false;

  return profile.admin_roles.includes(role);
}

/**
 * Get all admin roles for the current user.
 * Super admins and developers get all roles.
 */
export async function getAdminRoles(): Promise<AdminRole[]> {
  if (resolveBackend("session") === "playaos") {
    const member = await getCurrentMember();
    if (!member) return [];
    if (isSuperAdmin(member.adminRoles, member.isDeveloper)) return [...ADMIN_ROLES];
    return getAdminRolesFromProfile({ admin_roles: member.adminRoles });
  }
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return [];

  const { data } = await getProfileById(supabase, user.id, "role, admin_roles, is_developer");

  if (!data) return [];

  const profile = data as { role: string | null; admin_roles: string[] | null; is_developer?: boolean };

  // Super admins and developers have all roles
  if (isSuperAdmin(profile.admin_roles ?? [], profile.is_developer === true)) {
    return [...ADMIN_ROLES];
  }

  return (profile.admin_roles as AdminRole[]) ?? [];
}

/**
 * Check if the current user has the finance admin role.
 */
export async function requireFinanceRole(): Promise<boolean> {
  return hasAdminRole("finance");
}
