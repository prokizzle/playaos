import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

/** Common field sets for application queries */
export const APPLICATION_FIELDS = {
  summary: "id, user_id, status, created_at",
  forReview: "id, user_id, status, created_at, referral_source, burning_man_before, why_join",
  withProfile: "id, user_id, status, created_at, profile:profiles!user_id(id, name, email, phone)",
  full: "*",
} as const;

type ApplicationStatus = "pending" | "invite_sent" | "interview_scheduled" | "approved" | "waitlisted" | "rejected";

type ApplicationFilters = {
  status?: ApplicationStatus | ApplicationStatus[];
  year?: number;
  virginBurner?: boolean;
  hasReferral?: boolean;
  search?: string;
};

/**
 * Get an application by ID.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getApplicationById(supabase: Client, id: string, fields: string = APPLICATION_FIELDS.withProfile) {
  return supabase.from("applications").select(fields).eq("id", id).single();
}

/**
 * Get an application by user ID.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getApplicationByUserId(
  supabase: Client,
  userId: string,
  year?: number,
  fields: string = APPLICATION_FIELDS.summary,
) {
  let query = supabase.from("applications").select(fields).eq("user_id", userId);
  if (year) {
    query = query.eq("year", year);
  }
  return query.single();
}

/**
 * List applications with optional filters.
 * Returns the Supabase query builder - caller can add .order(), .limit(), etc.
 */
export function listApplications(
  supabase: Client,
  filters: ApplicationFilters = {},
  fields: string = APPLICATION_FIELDS.withProfile,
) {
  let query = supabase.from("applications").select(fields);

  if (filters.status) {
    if (Array.isArray(filters.status)) {
      query = query.in("status", filters.status);
    } else {
      query = query.eq("status", filters.status);
    }
  }
  if (filters.year) {
    query = query.eq("year", filters.year);
  }
  if (filters.virginBurner !== undefined) {
    query = query.eq("burning_man_before", !filters.virginBurner);
  }
  if (filters.hasReferral !== undefined) {
    query = filters.hasReferral ? query.not("referral_source", "is", null) : query.is("referral_source", null);
  }

  return query;
}

/**
 * Count applications by status for a given year.
 */
export function countApplicationsByStatus(supabase: Client, year?: number) {
  let query = supabase.from("applications").select("status", { count: "exact", head: false });

  if (year) {
    query = query.eq("year", year);
  }

  return query;
}
