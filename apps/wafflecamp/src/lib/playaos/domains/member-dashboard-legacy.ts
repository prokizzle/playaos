import { redirect } from "next/navigation";

import { getOnboardingSteps } from "@/lib/cms";
import { logError } from "@/lib/errors/logger";
import { getGateStatuses } from "@/lib/gates/server";
import { getMemberDuesStatus } from "@/lib/payments/member-dues-status";
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries";
import { getYearsAttended } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";

interface OnboardingStatus {
  pay_dues: boolean;
  pay_rv_dues: boolean;
  owns_rv_shelter: boolean;
  has_shelter: boolean;
}

interface CampSettings {
  whatsapp_invite_url?: string;
  instagram_url?: string;
  camp_list_url?: string;
}

interface PendingDocument {
  id: string;
  name: string;
}

export async function loadLegacyMemberDashboard() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Profile id = auth user id
  const { data: profile } = await getProfileById(supabase, user.id, PROFILE_FIELDS.full);

  if (!profile) {
    redirect("/login");
  }

  // Run all independent queries in parallel (all depend on user.id/year but not each other)
  const year = new Date().getFullYear();
  const today = new Date().toISOString().split("T")[0];

  const [
    duesStatusResult,
    { data: shifts },
    { data: allRequiredDocs },
    { data: signedDocs },
    { data: importantDates, error: importantDatesError },
    { data: upcomingMeetingsRaw },
    { data: myMeetingRsvps },
    gateStatuses,
    { data: shelterAssignment, error: shelterError },
    campSettingsResult,
    cmsOnboardingSteps,
    yearsAttended,
  ] = await Promise.all([
    getMemberDuesStatus(supabase, user.id),

    supabase
      .from("shift_signups")
      .select(`
        shift:shifts!shift_signups_shift_id_fkey!inner(
          shift_date,
          start_time,
          end_time,
          shift_type:shift_types(name)
        )
      `)
      .eq("user_id", user.id)
      .eq("shift.is_published", true)
      .gte("shift.shift_date", today)
      .limit(3),

    supabase.from("documents").select("id, name").eq("document_type", "required").eq("is_active", true),

    supabase.from("document_signatures").select("document_id").eq("user_id", user.id),

    supabase
      .from("important_dates")
      .select("*")
      .eq("year", year)
      .or(`date.gte.${today},end_date.gte.${today}`)
      .order("date", { ascending: true })
      .limit(5),

    supabase
      .from("meetings")
      .select(`
        id,
        title,
        is_mandatory,
        target_group,
        date_options:meeting_date_options!meeting_date_options_meeting_id_fkey(starts_at)
      `)
      .eq("year", year)
      .eq("is_active", true)
      .limit(5),

    supabase.from("meeting_rsvps").select("meeting_id").eq("user_id", user.id),

    getGateStatuses(supabase, user.id),

    supabase
      .from("shelter_assignments")
      .select("id, shelters!inner(year)")
      .eq("user_id", user.id)
      .eq("shelters.year", year)
      .limit(1)
      .maybeSingle(),

    supabase.from("camp_settings" as "profiles").select("key, value") as unknown as Promise<{
      data: Array<{ key: string; value: string }> | null;
    }>,

    getOnboardingSteps(),
    getYearsAttended(supabase, user.id),
  ]);

  if (duesStatusResult.error) {
    logError(duesStatusResult.error, { action: "dashboard.duesStatus", userId: user.id });
  }

  if (shelterError) {
    logError(shelterError, { action: "dashboard.shelterAssignment", userId: user.id });
  }

  if (importantDatesError) {
    logError(importantDatesError, { action: "dashboard.importantDates", userId: user.id });
  }

  const hasPaidDues = duesStatusResult.data?.has_paid_base_dues ?? false;

  const signedDocIds = new Set((signedDocs || []).map((s) => s.document_id));
  const pendingDocuments: PendingDocument[] = (allRequiredDocs || [])
    .filter((d) => !signedDocIds.has(d.id))
    .map((d) => ({ id: d.id, name: d.name }));

  const rsvpedMeetingIds = new Set((myMeetingRsvps ?? []).map((r) => r.meeting_id));
  const now = new Date();
  const isAdmin = profile.role === "admin";
  const upcomingMeetings = (upcomingMeetingsRaw ?? [])
    .filter((m) => m.date_options.some((opt) => new Date(opt.starts_at) >= now))
    .filter((m) => {
      if (m.target_group === "all_members") return true;
      if (m.target_group === "admins") return isAdmin;
      return true;
    })
    .map((m) => ({
      id: m.id,
      title: m.title,
      is_mandatory: m.is_mandatory,
      earliest_date: m.date_options.map((opt) => opt.starts_at).sort()[0],
      has_rsvped: rsvpedMeetingIds.has(m.id),
    }))
    .slice(0, 3);

  const ownsRvShelter = gateStatuses.shelter.requirements.some((r) => r.id === "rv_fees");
  const hasPaidRvDues = gateStatuses.shelter.requirements.find((r) => r.id === "rv_fees")?.status === "complete";

  const onboardingStatus: OnboardingStatus = {
    pay_dues: hasPaidDues,
    pay_rv_dues: hasPaidRvDues ?? false,
    owns_rv_shelter: ownsRvShelter,
    has_shelter: !!shelterAssignment,
  };

  const campSettingsRows = campSettingsResult.data;
  const campSettings: CampSettings = {};
  for (const row of campSettingsRows || []) {
    campSettings[row.key as keyof CampSettings] = row.value;
  }

  return {
    profile: {
      name: profile.name,
      email: profile.email,
      first_name: profile.first_name,
      playa_name: profile.playa_name,
      home_city: profile.home_city,
      bio: profile.bio,
      profile_photo_path: profile.profile_photo_path,
      referral_code: profile.referral_code,
      dietary_restrictions: profile.dietary_restrictions,
      other_allergies: profile.other_allergies,
      has_epipen: profile.has_epipen,
    },
    yearsAttended,
    upcomingShiftCount: shifts?.length ?? 0,
    importantDates,
    pendingDocuments,
    upcomingMeetings,
    gateStatuses,
    onboardingStatus,
    campSettings,
    cmsOnboardingSteps,
  };
}
