import { AbilityBuilder, createMongoAbility, type MongoAbility } from "@casl/ability";

import { logError } from "@/lib/errors/logger";
import { getProfileById } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

import { ADMIN_ROLES, type AdminRole, getAdminRolesFromProfile } from "./admin-role-constants";

export { ADMIN_ROLES, type AdminRole, getAdminRolesFromProfile };
export type Action = "manage" | "create" | "read" | "update" | "delete";
export type Subject =
  | "all"
  | "Payment"
  | "Shift"
  | "Member"
  | "Settings"
  | "Email"
  | "Inventory"
  | "Shelter"
  | "Application"
  | "Document"
  | "Scholarship"
  | "Budget";

export type AppAbility = MongoAbility<[Action, Subject]>;

/**
 * Build a CASL ability instance from role + admin_roles.
 * Pure function — no DB calls. Use `getAbility()` for the server-side version.
 */
export function defineAbilitiesFor(role: string, adminRoles: string[], isDeveloper = false): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  if (role === "member" || role === "admin") {
    can("read", "Member");
  }

  if (role === "admin") {
    can("read", "all");

    if (adminRoles.includes("super_admin") || isDeveloper) {
      can("manage", "all");
    } else {
      if (adminRoles.includes("finance")) {
        can("manage", ["Payment", "Budget", "Scholarship"]);
      }
      if (adminRoles.includes("operations")) {
        can("manage", ["Shift", "Inventory", "Shelter"]);
      }
      if (adminRoles.includes("membership")) {
        can("manage", ["Member", "Application", "Document", "Email"]);
      }
      if (adminRoles.includes("scholarship")) {
        can("manage", "Scholarship");
      }
    }
  }

  return build();
}

/**
 * Get the CASL ability for the currently authenticated user.
 * Fetches profile from DB — use in server actions and API routes.
 *
 * Note: Currently scaffolding for phased CASL adoption. Fine-grained subject checks
 * (e.g., ability.can("manage", "Payment")) will replace manual role checks in follow-up PRs.
 */
export async function getAbility(): Promise<AppAbility> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return defineAbilitiesFor("applicant", []);
  }

  const { data: profile, error } = await getProfileById(supabase, user.id, "role, admin_roles, is_developer");

  if (error) {
    logError(error, { action: "getAbility.fetchProfile", extra: { userId: user.id } });
    return defineAbilitiesFor("applicant", []);
  }

  return defineAbilitiesFor(
    profile?.role ?? "applicant",
    getAdminRolesFromProfile(profile),
    (profile as { is_developer?: boolean })?.is_developer === true,
  );
}

/**
 * Check if admin_roles include super_admin (or user is developer).
 * Convenience helper for places that just need a boolean.
 */
export function isSuperAdmin(adminRoles: string[], isDeveloper = false): boolean {
  return adminRoles.includes("super_admin") || isDeveloper;
}
