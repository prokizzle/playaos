import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { ActionError, ForbiddenError, NotFoundError } from "@/lib/errors/errors";
import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;
type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

/** Valid profile roles. */
export type ProfileRole = "applicant" | "member" | "admin" | "super_admin";

/** Roles considered admin-level for access control. */
export const ADMIN_LEVEL_ROLES: readonly ProfileRole[] = ["admin", "super_admin"];

/**
 * Type guard: returns `true` when `role` is an admin-level role.
 * Use instead of `(ADMIN_LEVEL_ROLES as readonly string[]).includes(role)` to avoid
 * unsafe casts when checking `string | null` values from DB rows.
 */
export function isAdminLevelRole(role: string | null | undefined): role is ProfileRole {
  return role != null && (ADMIN_LEVEL_ROLES as readonly string[]).includes(role);
}

/**
 * Who may be named as someone's referrer.
 *
 * Three surfaces write `referred_by_user_id` — the public `/apply?ref=` link, the
 * member profile picker, and the admin applicant picker — and each used to answer
 * this differently: the referral link filtered on `role`, both pickers filtered on
 * `status`. They agreed only because the statuses in play happened to line up.
 *
 * Role is the axis that encodes membership: an applicant keeps `role: "applicant"`
 * through every status, so a status-only filter would start admitting applicants
 * the moment the lifecycle shifts.
 *
 * Deliberately NOT filtered on status. Vouching outlives participation — a member
 * who sits a year out, or is deactivated, keeps referring people, and those
 * referrals often get recorded after the fact. Gating the picker on `active` would
 * make exactly those people unselectable, which is the case the field exists to
 * capture. A referral is not cosmetic (referred applicants get a boost in review),
 * so this has to be one rule, not three.
 */
export const REFERRER_ELIGIBLE_ROLES: readonly ProfileRole[] = ["member", "admin", "super_admin"];

interface ReferrerFilterable<Q> {
  in(column: string, values: readonly string[]): Q;
}

/** Narrow a `profiles` query to people eligible to be a referrer. */
export function restrictToEligibleReferrers<Q extends ReferrerFilterable<Q>>(query: Q): Q {
  return query.in("role", REFERRER_ELIGIBLE_ROLES);
}

/** Common field sets for profile queries */
export const PROFILE_FIELDS = {
  summary: "id, name, first_name, last_name, email, role, status",
  forEmail: "id, name, first_name, last_name, email",
  forAuth: "id, role, status",
  forRole: "id, role",
  full: "*",
} as const;

/**
 * Get a profile by user ID.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getProfileById(supabase: Client, id: string, fields: string = PROFILE_FIELDS.summary) {
  // Cast to "*" so Supabase returns full ProfileRow type — avoids GenericStringError
  // while the runtime select string still narrows the actual columns returned.
  return supabase
    .from("profiles")
    .select(fields as "*")
    .eq("id", id)
    .single();
}

/**
 * Get a profile by email address.
 * Returns the Supabase query result with `.single()` — caller handles data/error.
 */
export function getProfileByEmail(supabase: Client, email: string, fields: string = PROFILE_FIELDS.summary) {
  return supabase
    .from("profiles")
    .select(fields as "*")
    .eq("email", email)
    .single();
}

type ProfileFilters = {
  role?: "applicant" | "member" | "admin" | "super_admin";
  status?: string;
};

/**
 * List profiles with optional filters.
 * Returns the Supabase query builder - caller can add .order(), .limit(), etc.
 *
 * Note: "is attending this year" is determined by row existence in member_camp_years,
 * not a column on profiles. Use member_camp_years queries for attending filters.
 */
export function listProfiles(supabase: Client, filters: ProfileFilters = {}, fields: string = PROFILE_FIELDS.summary) {
  let query = supabase.from("profiles").select(fields as "*");

  if (filters.role) {
    query = query.eq("role", filters.role);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  return query;
}

/** Profile row shape returned by {@link PROFILE_FIELDS.forAuth}. */
export type AdminProfileRow = {
  id: string;
  role: "admin" | "super_admin";
  status: string | null;
};

/** PostgREST PGRST116: `.single()` when the select returns zero or multiple rows. */
export function isNoRowForSingle(error: PostgrestError): boolean {
  return error.code === "PGRST116";
}

/** Profile summary shape returned by {@link getProfileSummaryById}. */
export type ProfileSummary = {
  id: string;
  name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  role: ProfileRole | null;
  status: string | null;
};

/**
 * Get a profile summary by user ID. Throws on missing profile or DB error.
 * Use when you need the profile data and want error handling built in.
 */
export async function getProfileSummaryById(supabase: Client, userId: string): Promise<ProfileSummary> {
  const { data, error } = await getProfileById(supabase, userId, PROFILE_FIELDS.summary);
  if (error) {
    if (isNoRowForSingle(error)) {
      throw new NotFoundError("Profile", userId);
    }
    throw new ActionError(error.message, "DATABASE");
  }
  if (!data) {
    throw new NotFoundError("Profile", userId);
  }
  return data as unknown as ProfileSummary;
}

/**
 * Check whether a user's role is in the allowed set. Returns `true`/`false` — never throws
 * for authorization failures. Use in API routes where you return an HTTP error response.
 */
export async function hasProfileRole(
  supabase: Client,
  userId: string,
  allowedRoles: readonly ProfileRole[],
): Promise<boolean> {
  const { data, error } = await getProfileById(supabase, userId, PROFILE_FIELDS.forRole);
  if (error || !data) return false;
  const role = (data as unknown as { role: ProfileRole }).role;
  return allowedRoles.includes(role);
}

/**
 * Assert that a user's role is in the allowed set. Throws {@link ForbiddenError} on mismatch
 * and {@link NotFoundError} when the profile does not exist. Use in server actions.
 */
export async function requireProfileRole(
  supabase: Client,
  userId: string,
  allowedRoles: readonly ProfileRole[],
): Promise<ProfileRole> {
  const { data, error } = await getProfileById(supabase, userId, PROFILE_FIELDS.forRole);
  if (error) {
    if (isNoRowForSingle(error)) {
      throw new NotFoundError("Profile", userId);
    }
    throw new ActionError(error.message, "DATABASE");
  }
  if (!data) {
    throw new NotFoundError("Profile", userId);
  }
  const role = (data as unknown as { role: ProfileRole }).role;
  if (!allowedRoles.includes(role)) {
    throw new ForbiddenError("Insufficient role");
  }
  return role;
}

/**
 * Ensures the user is an admin or super_admin. Used by admin-only server actions
 * so role checks go through shared profile helpers instead of ad hoc `.from("profiles")` queries.
 */
export async function requireAdminProfile(supabase: Client, userId: string): Promise<AdminProfileRow> {
  const { data, error } = await getProfileById(supabase, userId, PROFILE_FIELDS.forAuth);
  if (error) {
    if (isNoRowForSingle(error)) {
      throw new NotFoundError("Profile", userId);
    }
    throw new ActionError(error.message, "DATABASE");
  }
  if (!data) {
    throw new NotFoundError("Profile", userId);
  }
  const row = data as unknown as Pick<ProfileRow, "id" | "role" | "status">;
  if (row.role !== "admin" && row.role !== "super_admin") {
    throw new ForbiddenError("Admin access required");
  }
  return row as AdminProfileRow;
}

/**
 * Validates that the user has admin-level access (role = admin, super_admin, or is_developer),
 * then returns adminRoles and isDeveloper for the caller to run a further isSuperAdmin() check.
 * Does NOT itself enforce super-admin access — callers must call isSuperAdmin() on the result.
 */
export async function requireAdminProfileWithRoles(
  supabase: Client,
  userId: string,
): Promise<{ adminRoles: string[]; isDeveloper: boolean }> {
  const { data, error } = await getProfileById(supabase, userId, "id, role, admin_roles, is_developer");

  if (error || !data) {
    throw new ActionError("Failed to load admin permissions", "DATABASE");
  }

  const row = data as unknown as { role: string; admin_roles: string[] | null; is_developer?: boolean };
  const adminRoles = Array.isArray(row.admin_roles) ? row.admin_roles : [];
  const isDeveloper = row.is_developer === true;

  if (!ADMIN_LEVEL_ROLES.includes(row.role as ProfileRole) && !isDeveloper) {
    throw new ForbiddenError("Admin access required");
  }

  return { adminRoles, isDeveloper };
}
