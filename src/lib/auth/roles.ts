import { createClient } from "@/lib/supabase/server";

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

// Extended profile type until migration is applied and types regenerated
interface ProfileWithRoles {
  role: string | null;
  admin_roles: string[] | null;
  is_developer?: boolean | null;
}

/**
 * Check if the current user has a specific admin role
 */
export async function hasAdminRole(role: AdminRole): Promise<boolean> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return false;

  // Query with explicit column selection
  // admin_roles may not exist until migration runs - handle gracefully
  const { data } = await supabase.from("profiles").select("role, admin_roles, is_developer").eq("id", user.id).single();

  if (!data) return false;

  // Cast to extended type (is_developer may not exist until migration 00072)
  const profile = data as unknown as ProfileWithRoles;

  // Super admins and developers have all roles
  if (profile.role === "super_admin" || profile.is_developer === true) return true;

  // Check if user has the specific role in admin_roles array
  // If admin_roles column doesn't exist yet, fall back to allowing admins
  if (!profile.admin_roles) {
    // Fallback: allow any admin to access finance pages until migration runs
    return profile.role === "admin" || profile.role === "super_admin";
  }

  return profile.admin_roles.includes(role);
}

/**
 * Get all admin roles for the current user
 */
export async function getAdminRoles(): Promise<AdminRole[]> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return [];

  const { data } = await supabase.from("profiles").select("role, admin_roles, is_developer").eq("id", user.id).single();

  if (!data) return [];

  // Cast to extended type (is_developer may not exist until migration 00072)
  const profile = data as unknown as ProfileWithRoles;

  // Super admins and developers have all roles
  if (profile.role === "super_admin" || profile.is_developer === true) {
    return ["finance", "operations", "membership", "scholarship"];
  }

  // Fallback if admin_roles not yet available
  if (!profile.admin_roles && (profile.role === "admin" || profile.role === "super_admin")) {
    return ["finance", "operations", "membership", "scholarship"];
  }

  return (profile.admin_roles as AdminRole[]) ?? [];
}

/**
 * Require finance role or redirect
 * Use this at the top of finance-only pages
 */
export async function requireFinanceRole(): Promise<boolean> {
  return hasAdminRole("finance");
}
