import { requireAuth } from "@/lib/errors/helpers";
import { hasGoogleTokens } from "@/lib/google/tokens";
import { createServiceClient } from "@/lib/supabase/server";
export async function getLegacySchedulingSettings() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  const { data: interviewer, error } = await supabase
    .from("interviewers")
    .select(
      "id,scheduling_type,external_scheduling_url,interviewer_availability(id,day_of_week,start_time,end_time,timezone),availability_overrides(id,override_date,override_type,start_time,end_time,reason)",
    )
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  const bookings = interviewer
    ? await supabase
        .from("interview_bookings")
        .select("id,candidate_name,candidate_email,starts_at,ends_at,application_id")
        .eq("interviewer_id", interviewer.id)
        .eq("status", "confirmed")
        .gt("starts_at", new Date().toISOString())
        .order("starts_at")
    : { data: [], error: null };
  if (bookings.error) throw bookings.error;
  return {
    googleConnected: await hasGoogleTokens(supabase, user.id),
    interviewer: interviewer
      ? {
          id: interviewer.id,
          schedulingType: interviewer.scheduling_type,
          externalSchedulingUrl: interviewer.external_scheduling_url,
        }
      : null,
    availability: (interviewer?.interviewer_availability ?? []).map((row) => ({
      id: row.id,
      dayOfWeek: row.day_of_week,
      startTime: row.start_time,
      endTime: row.end_time,
      timezone: row.timezone,
    })),
    overrides: (interviewer?.availability_overrides ?? []).map((row) => ({
      id: row.id,
      overrideDate: row.override_date,
      overrideType: row.override_type,
      startTime: row.start_time,
      endTime: row.end_time,
      reason: row.reason,
    })),
    bookings: (bookings.data ?? []).map((row) => ({
      id: row.id,
      candidateName: row.candidate_name,
      candidateEmail: row.candidate_email,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      applicationId: row.application_id,
    })),
  };
}
