import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AlertTriangle, Calendar, Copy, FileText, UtensilsCrossed } from "lucide-react";

import { CampReadinessChecklist } from "@/components/dashboard/camp-readiness-checklist";
import {
  type CampSettings,
  GettingStartedChecklist,
  type OnboardingStatus,
  type PendingDocument,
} from "@/components/dashboard/getting-started-checklist";
import { ProfileCard } from "@/components/dashboard/profile-card";
import { UpcomingMeetingsWidget } from "@/components/dashboard/upcoming-meetings-widget";
import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { getCampBranding, getCampFeatures } from "@/config/camp";
import { getOnboardingSteps } from "@/lib/cms";
import { logError } from "@/lib/errors/logger";
import { getGateStatuses } from "@/lib/gates/server";
import { getYearsAttended } from "@/lib/queries/camp-years";
import { getLogoProps } from "@/lib/sanity/site-settings";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Profile id = auth user id
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single();

  if (!profile) {
    redirect("/login");
  }

  const { offersMeals } = getCampFeatures();

  // Run all independent queries in parallel (all depend on user.id/year but not each other)
  const year = new Date().getFullYear();
  const today = new Date().toISOString().split("T")[0];

  const [
    { data: duesStatus },
    { data: shifts },
    { data: allRequiredDocs },
    { data: signedDocs },
    { data: importantDates },
    { data: upcomingMeetingsRaw },
    { data: myMeetingRsvps },
    gateStatuses,
    { data: shelterAssignment, error: shelterError },
    campSettingsResult,
    cmsOnboardingSteps,
    yearsAttended,
    logo,
  ] = await Promise.all([
    supabase.from("member_dues_status").select("has_paid_base_dues, total_paid").eq("user_id", user.id).single(),

    supabase
      .from("shift_signups")
      .select(`
        shift:shifts!inner(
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
      .eq("is_visible", true)
      .gte("date", today)
      .order("date", { ascending: true })
      .limit(5),

    supabase
      .from("meetings")
      .select(`
        id,
        title,
        is_mandatory,
        target_group,
        date_options:meeting_date_options(starts_at)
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
    getLogoProps(),
  ]);

  if (shelterError) {
    logError(shelterError, { action: "dashboard.shelterAssignment", userId: user.id });
  }

  const hasPaidDues = duesStatus?.has_paid_base_dues === true;

  const signedDocIds = new Set((signedDocs || []).map((s) => s.document_id));
  const pendingDocuments: PendingDocument[] = (allRequiredDocs || [])
    .filter((d) => !signedDocIds.has(d.id))
    .map((d) => ({ id: d.id, name: d.name }));
  const unsignedDocsCount = pendingDocuments.length;

  const rsvpedMeetingIds = new Set((myMeetingRsvps ?? []).map((r) => r.meeting_id));
  const now = new Date();
  const isAdmin = profile.role === "admin" || profile.role === "super_admin";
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

  const mandatoryMeetingsWithoutRsvp = upcomingMeetings.filter((m) => m.is_mandatory && !m.has_rsvped);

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

  const referralLink = `${getCampBranding().appUrl}/apply?ref=${profile.referral_code}`;

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
        <div>
          <h1 className="font-bold text-3xl">Welcome back, {(profile.name || "").split(" ")[0]}!</h1>
          <p className="text-base-content/60">Here&apos;s your camp status</p>
        </div>
        <Image
          src={logo.src}
          alt={logo.alt}
          width={1800}
          height={1800}
          className="hidden h-32 w-32 object-contain sm:block lg:h-40 lg:w-40"
        />
      </div>

      {/* Mandatory meeting banner */}
      {mandatoryMeetingsWithoutRsvp.length > 0 && (
        <div className="alert alert-warning">
          <AlertTriangle className="h-5 w-5" />
          <div>
            <p className="font-medium">
              You have {mandatoryMeetingsWithoutRsvp.length} mandatory meeting
              {mandatoryMeetingsWithoutRsvp.length > 1 ? "s" : ""} that need your RSVP
            </p>
            <Link href="/member/meetings" className="link text-sm">
              RSVP now
            </Link>
          </div>
        </div>
      )}

      {/* Profile Card + Status Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Profile Card - takes 2 columns */}
        <div className="md:col-span-2">
          <ProfileCard
            name={profile.name ?? ""}
            firstName={(profile as { first_name?: string }).first_name || profile.name?.split(" ")[0] || ""}
            playaName={(profile as { playa_name?: string }).playa_name}
            homeCity={(profile as { home_city?: string }).home_city}
            bio={(profile as { bio?: string }).bio}
            yearsAttended={yearsAttended}
            photoUrl={profile.profile_photo_path}
          />
        </div>

        {/* Shifts */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex flex-row items-center justify-between pb-2">
              <h3 className="font-medium text-sm">Shifts</h3>
              <Calendar className="h-4 w-4 text-base-content/60" />
            </div>
            <div className="font-bold text-2xl">{shifts?.length || 0} upcoming</div>
            <Link href="/member/shifts" className="link link-primary h-auto p-0 text-sm">
              View shifts
            </Link>
          </div>
        </div>

        {/* Important Dates */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h3 className="font-medium text-sm">Next Up</h3>
            {importantDates && importantDates.length > 0 ? (
              <>
                <div className="font-bold text-lg">
                  {new Date(`${importantDates[0].date}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </div>
                <p className="text-base-content/60 text-sm">{importantDates[0].title}</p>
              </>
            ) : (
              <p className="text-base-content/60 text-sm">No upcoming dates</p>
            )}
          </div>
        </div>
      </div>

      {/* Upcoming Meetings */}
      <UpcomingMeetingsWidget meetings={upcomingMeetings} />

      {/* Getting Started Checklist - shows onboarding items */}
      <GettingStartedChecklist
        status={onboardingStatus}
        settings={campSettings}
        pendingDocuments={pendingDocuments}
        cmsSuggestions={cmsOnboardingSteps}
      />

      {/* Camp Readiness Checklist - show if not 100% ready */}
      {gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}

      {/* Dietary Info (only when camp offers meals) */}
      {offersMeals && (
        <DietaryInfoCard
          restrictions={profile.dietary_restrictions || []}
          otherAllergies={(profile as Record<string, unknown>).other_allergies as string | null}
          hasEpipen={profile.has_epipen || false}
        />
      )}

      {/* Push Notification Opt-In */}
      <OneSignalSubscribe />

      {/* Referral Link */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Your Referral Link</h2>
          <p className="text-base-content/60">Share this link to invite friends to camp</p>
          <div className="flex gap-2">
            <code className="flex-1 overflow-hidden text-ellipsis rounded bg-base-200 px-3 py-2 text-sm">
              {referralLink}
            </code>
            <button type="button" className="btn btn-outline btn-square">
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* To Do */}
      {unsignedDocsCount && unsignedDocsCount > 0 && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Documents Needed
            </h2>
            <p className="mb-4 text-base-content/60">
              You have {unsignedDocsCount} document
              {unsignedDocsCount > 1 ? "s" : ""} that need your attention.
            </p>
            <Link href="/member/documents" className="btn btn-primary">
              View Documents
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

const DIETARY_LABELS: Record<string, string> = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  nut_allergy: "Nut allergy",
  none: "None",
};

function DietaryInfoCard({
  restrictions,
  otherAllergies,
  hasEpipen,
}: {
  restrictions: string[];
  otherAllergies: string | null;
  hasEpipen: boolean;
}) {
  const hasRestrictions = restrictions.length > 0 && !restrictions.includes("none");
  const hasOther = !!otherAllergies;

  if (!hasRestrictions && !hasOther && !hasEpipen) return null;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5" />
            Your Dietary Info
          </h2>
          <Link href="/member/profile" className="link link-primary text-sm">
            Edit
          </Link>
        </div>
        <p className="text-base-content/60 text-sm">
          The kitchen team uses this to plan meals. Make sure it&apos;s up to date!
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {hasRestrictions &&
            restrictions.map((r) => (
              <span key={r} className="badge badge-outline">
                {DIETARY_LABELS[r] || r}
              </span>
            ))}
          {hasOther && <span className="badge badge-warning badge-outline">{otherAllergies}</span>}
          {hasEpipen && <span className="badge badge-error">Carries EpiPen</span>}
        </div>
      </div>
    </div>
  );
}
