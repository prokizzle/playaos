import { cookies } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AlertTriangle, Calendar, Copy, FileText, UtensilsCrossed } from "lucide-react";

import { uploadPhoto } from "@/app/(portal)/member/profile/actions";
import { CampReadinessChecklist } from "@/components/dashboard/camp-readiness-checklist";
import { GettingStartedChecklist } from "@/components/dashboard/getting-started-checklist";
import { ProfileCard } from "@/components/dashboard/profile-card";
import { UpcomingMeetingsWidget } from "@/components/dashboard/upcoming-meetings-widget";
import { getGravatarUrl } from "@/lib/gravatar";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { PhotoGateStep } from "../onboarding/photo-gate-step";

export default async function DashboardPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  const {
    profile,
    yearsAttended,
    upcomingShiftCount,
    importantDates,
    pendingDocuments,
    upcomingMeetings,
    gateStatuses,
    onboardingStatus,
    campSettings,
    cmsOnboardingSteps,
  } = await getPlayaos(token).memberPortal.getDashboard();
  const unsignedDocsCount = pendingDocuments.length;
  const mandatoryMeetingsWithoutRsvp = upcomingMeetings.filter(
    (meeting) => meeting.is_mandatory && !meeting.has_rsvped,
  );
  const cookieStore = await cookies();
  const photoGateSkipped = cookieStore.get("photo_gate_skipped")?.value === "1";

  const referralLink = profile.referral_code
    ? `${process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com"}/apply?ref=${profile.referral_code}`
    : null;

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
        <div>
          <h1 className="font-bold text-3xl">Welcome back, {(profile.name || "").split(" ")[0]}!</h1>
          <p className="text-base-content/60">Here&apos;s your camp status</p>
        </div>
        <Image
          src="/images/mascots/acid-cat-1.webp"
          alt=""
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
            gravatarUrl={getGravatarUrl(profile.email, 96, "404")}
          />
        </div>

        {/* Shifts */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex flex-row items-center justify-between pb-2">
              <h3 className="font-medium text-sm">Shifts</h3>
              <Calendar className="h-4 w-4 text-base-content/60" />
            </div>
            <div className="font-bold text-2xl">{upcomingShiftCount} upcoming</div>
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
                <Link href="/member/important-dates" className="text-primary text-xs hover:underline">
                  View all →
                </Link>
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

      {/* Photo gate prompt */}
      {gateStatuses.photo.status === "locked" && !photoGateSkipped && <PhotoGateStep actions={{ uploadPhoto }} />}

      {/* Camp Readiness Checklist - show if not 100% ready */}
      {gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}

      {/* Dietary Info */}
      <DietaryInfoCard
        restrictions={profile.dietary_restrictions || []}
        otherAllergies={(profile as Record<string, unknown>).other_allergies as string | null}
        hasEpipen={profile.has_epipen || false}
      />

      {/* Referral Link */}
      {referralLink && (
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
      )}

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
