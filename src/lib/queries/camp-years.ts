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
  const { data } = await supabase.from("member_camp_years").select("year").eq("user_id", userId).order("year");
  return data?.map((r: { year: number }) => r.year) ?? [];
}

/**
 * Check if a member is attending a given year (replaces is_attending_this_year).
 *
 * A member is considered "attending" only when attendance_response === "attending".
 */
export async function isAttending(supabase: SupabaseClient, userId: string, year: number) {
  const { data } = await supabase
    .from("member_camp_years")
    .select("*")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();

  const row = data as { attendance_response?: AttendanceResponse | null } | null;
  return row?.attendance_response === "attending";
}
