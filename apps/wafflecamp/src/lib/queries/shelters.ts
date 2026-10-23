import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

/** Common field sets for shelter queries */
export const SHELTER_FIELDS = {
  summary: "id, name, shelter_type, max_occupants, year",
  withOwner:
    "id, name, shelter_type, max_occupants, rv_length_ft, rv_amperage, year, owner:profiles!owner_user_id(id, name, email)",
  full: "*",
} as const;

export const SHELTER_ASSIGNMENT_FIELDS = {
  summary: "id, shelter_id, user_id, assigned_at",
  withShelter: "id, shelter_id, user_id, assigned_at, shelter:shelters!shelter_id(id, name, shelter_type)",
  withMember: "id, shelter_id, user_id, assigned_at, profile:profiles!user_id(id, name, email)",
  full: "*",
} as const;

type ShelterType = "rv" | "shiftpod" | "tent" | "hexayurt" | "other";

type ShelterFilters = {
  ownerId?: string;
  shelterType?: ShelterType;
  year?: number;
  hasVacancy?: boolean;
};

type ShelterAssignmentFilters = {
  shelterId?: string;
  userId?: string;
  year?: number;
};

/**
 * Get a shelter by ID.
 */
export function getShelterById(supabase: Client, id: string, fields: string = SHELTER_FIELDS.withOwner) {
  return supabase.from("shelters").select(fields).eq("id", id).single();
}

/**
 * Get a shelter by owner user ID.
 */
export function getShelterByOwnerId(
  supabase: Client,
  ownerId: string,
  year?: number,
  fields: string = SHELTER_FIELDS.summary,
) {
  let query = supabase.from("shelters").select(fields).eq("owner_user_id", ownerId);
  if (year) {
    query = query.eq("year", year);
  }
  return query.single();
}

/**
 * List shelters with optional filters.
 */
export function listShelters(
  supabase: Client,
  filters: ShelterFilters = {},
  fields: string = SHELTER_FIELDS.withOwner,
) {
  let query = supabase.from("shelters").select(fields);

  if (filters.ownerId) {
    query = query.eq("owner_user_id", filters.ownerId);
  }
  if (filters.shelterType) {
    query = query.eq("shelter_type", filters.shelterType);
  }
  if (filters.year) {
    query = query.eq("year", filters.year);
  }

  return query;
}

/**
 * Get shelter assignment for a user.
 */
export function getShelterAssignment(
  supabase: Client,
  userId: string,
  year?: number,
  fields: string = SHELTER_ASSIGNMENT_FIELDS.withShelter,
) {
  let query = supabase.from("shelter_assignments").select(fields).eq("user_id", userId);

  if (year) {
    // Need to join through shelter to filter by year
    query = query.eq("shelter.year", year);
  }

  return query.single();
}

/**
 * List shelter assignments with optional filters.
 */
export function listShelterAssignments(
  supabase: Client,
  filters: ShelterAssignmentFilters = {},
  fields: string = SHELTER_ASSIGNMENT_FIELDS.withMember,
) {
  let query = supabase.from("shelter_assignments").select(fields);

  if (filters.shelterId) {
    query = query.eq("shelter_id", filters.shelterId);
  }
  if (filters.userId) {
    query = query.eq("user_id", filters.userId);
  }

  return query;
}

/**
 * Get shelter occupancy view data.
 * This view shows shelters with their occupants.
 */
export function getShelterOccupancy(supabase: Client, shelterId?: string) {
  let query = supabase.from("shelter_occupancy").select("*");

  if (shelterId) {
    query = query.eq("shelter_id", shelterId);
  }

  return query;
}

/**
 * Get RV amperage totals view data.
 */
export function getRvAmperageTotals(supabase: Client) {
  return supabase.from("rv_amperage_totals").select("*");
}

/**
 * Get shelter type distribution view data.
 */
export function getShelterTypeDistribution(supabase: Client) {
  return supabase.from("shelter_type_distribution").select("*");
}
