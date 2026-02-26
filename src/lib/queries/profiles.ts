import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

/** Common field sets for profile queries */
export const PROFILE_FIELDS = {
  summary: "id, name, first_name, last_name, email, role, status",
  forEmail: "id, name, first_name, last_name, email",
  forAuth: "id, role, status",
  full: "*",
} as const;

/**
 * Get a profile by user ID.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getProfileById(supabase: Client, id: string, fields: string = PROFILE_FIELDS.summary) {
  return supabase.from("profiles").select(fields).eq("id", id).single();
}

/**
 * Get a profile by email address.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getProfileByEmail(supabase: Client, email: string, fields: string = PROFILE_FIELDS.summary) {
  return supabase.from("profiles").select(fields).eq("email", email).single();
}

type ProfileFilters = {
  role?: "applicant" | "member" | "admin";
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
  let query = supabase.from("profiles").select(fields);

  if (filters.role) {
    query = query.eq("role", filters.role);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  return query;
}
