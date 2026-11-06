import { getProfileById } from "@/lib/queries";
import { getConfiguredCampYear } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";
export async function getLegacyMemberShiftView() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  // Profile id = auth user id
  // Travel dates for the camp's configured year, never the clock (ADR-132); none without one.
  const configuredYear = await getConfiguredCampYear(supabase);
  const [{ data: profile }, { data: campYear }] = await Promise.all([
    getProfileById(supabase, user.id, "id, status"),
    configuredYear === null
      ? Promise.resolve({ data: null })
      : supabase
          .from("member_camp_years")
          .select("arrival_date, departure_date")
          .eq("user_id", user.id)
          .eq("year", configuredYear)
          .maybeSingle(),
  ]);

  if (!profile) throw new Error("Profile not found");

  // Get member's assigned shifts with coworkers (only published shifts)
  const { data: mySignups } = await supabase
    .from("shift_signups")
    .select(`
      id,
      status,
      shift:shifts!shift_signups_shift_id_fkey!inner(
        id,
        shift_date,
        start_time,
        end_time,
        is_published,
        shift_type:shift_types(name),
        shift_signups!shift_signups_shift_id_fkey(
          user_id,
          profile:profiles!shift_signups_user_id_fkey(name)
        )
      )
    `)
    .eq("user_id", user.id)
    .eq("shift.is_published", true);

  const myShifts =
    mySignups?.map((s) => ({
      signup_id: s.id,
      shift_id: s.shift?.id || "",
      shift_type_name: s.shift?.shift_type?.name || "Unknown",
      shift_date: s.shift?.shift_date || "",
      start_time: s.shift?.start_time || "",
      end_time: s.shift?.end_time || "",
      status: s.status ?? "signed_up",
      coworkers:
        s.shift?.shift_signups
          ?.filter((signup) => signup.user_id !== user.id)
          .map((signup) => signup.profile?.name || "Unknown") || [],
    })) || [];

  return {
    arrivalDate: campYear?.arrival_date ?? null,
    departureDate: campYear?.departure_date ?? null,
    shifts: myShifts,
  };
}
