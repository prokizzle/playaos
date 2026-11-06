import type { SupabaseClient } from "@supabase/supabase-js";

import type { AttendanceResponse as ContractAttendanceResponse } from "@/lib/contracts/attendance";

export type AttendanceResponse = ContractAttendanceResponse;

/**
 * Upsert a member's camp year data.
 * Creates the row if it doesn't exist, merges fields if it does.
 */
export async function upsertCampYear(
  supabase: SupabaseClient,
  userId: string,
  year: number,
  fields: Record<string, unknown> = {},
) {
  return supabase
    .from("member_camp_years")
    .upsert({ user_id: userId, year, ...fields, updated_at: new Date().toISOString() }, { onConflict: "user_id,year" });
}

/**
 * Get a member's camp year data for a specific year.
 */
export async function getCampYear(supabase: SupabaseClient, userId: string, year: number) {
  return supabase.from("member_camp_years").select("*").eq("user_id", userId).eq("year", year).maybeSingle();
}

/**
 * Get all years a member has attended (replaces years_attended array).
 *
 * NOTE: This intentionally treats any camp year row as an attended year,
 * regardless of attendance_response, to preserve historical semantics
 * where years_attended was a simple list of years the member camped.
 */
export async function getYearsAttended(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.from("member_camp_years").select("year").eq("user_id", userId).order("year");
  if (error) {
    return [];
  }
  return data?.map((r: { year: number }) => r.year) ?? [];
}

/**
 * Check if a member is attending a given year (replaces is_attending_this_year).
 *
 * A member is considered "attending" only when attendance_response === "attending".
 */
export async function isAttending(supabase: SupabaseClient, userId: string, year: number) {
  const { data, error } = await supabase
    .from("member_camp_years")
    .select("attendance_response")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();

  if (error) throw error;
  const row = data as { attendance_response?: AttendanceResponse | null } | null;
  return row?.attendance_response === "attending";
}

/**
 * Returns the operational bookkeeping year used as the default in admin reports.
 * Preference order:
 * 1) latest planning/active year
 * 2) latest known camp year
 * 3) current calendar year (last-resort fallback)
 */
export async function getOperationalCampYear(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.from("camp_years").select("year, status").order("year", { ascending: false });

  if (error || !data || data.length === 0) {
    return new Date().getFullYear();
  }

  const operational = data.find((row) => row.status === "planning" || row.status === "active");
  if (operational) {
    return operational.year;
  }

  return data[0].year;
}

/**
 * The camp's configured year from stored `camp_years` rows only (ADR-132: never the clock).
 * Preference order matches `getOperationalCampYear` (latest planning/active, else latest known),
 * but returns null when no year is stored and throws when the query fails.
 */
export async function getConfiguredCampYear(supabase: SupabaseClient): Promise<number | null> {
  const { data, error } = await supabase.from("camp_years").select("year, status").order("year", { ascending: false });
  if (error) throw error;
  if (!data || data.length === 0) return null;
  const operational = data.find((row) => row.status === "planning" || row.status === "active");
  return (operational ?? data[0]).year;
}
