import Image from "next/image";
import Link from "next/link";

import { and, asc, eq, gte } from "drizzle-orm";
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
import { requireOrgContext } from "@/lib/auth/clerk";
import { getOnboardingSteps } from "@/lib/cms";
import { db } from "@/lib/drizzle";
import {
  campSettings,
  documentSignatures,
  documents,
  importantDates,
  meetingDateOptions,
  meetingRsvps,
  meetings,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shiftSignups,
  shiftTypes,
  shifts,
  shelters,
} from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getGateStatuses } from "@/lib/gates/server";
import { getYearsAttended } from "@/lib/queries/camp-years";
import { getLogoProps } from "@/lib/sanity/site-settings";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const { profileId, orgId } = await requireOrgContext();

  // Profile id = auth user id
  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
  });

  if (!profile) {
    const { redirect } = await import("next/navigation");
    redirect("/login");
    return null;
  }

  const { offersMeals } = getCampFeatures();

  // Run all independent queries in parallel (all depend on profileId/year but not each other)
  const year = new Date().getFullYear();
  const today = new Date().toISOString().split("T")[0];

  // Note: getGateStatuses and some other features still use supabase client
  const supabase = await createClient();

  const [
    duesStatusRow,
    shiftsData,
    allRequiredDocs,
    signedDocs,
    importantDatesData,
    upcomingMeetingsRaw,
    myMeetingRsvps,
    gateStatuses,
    shelterAssignmentData,
    campSettingsRows,
    cmsOnboardingSteps,
    yearsAttended,
    logo,
  ] = await Promise.all([
    db
      .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues, totalPaid: memberDuesStatus.totalPaid })
      .from(memberDuesStatus)
      .where(eq(memberDuesStatus.userId, profileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),

    db
      .select({
        shiftDate: shifts.shiftDate,
        startTime: shifts.startTime,
        endTime: shifts.endTime,
        isPublished: shifts.isPublished,
        shiftTypeName: shiftTypes.name,
      })
      .from(shiftSignups)
      .leftJoin(shifts, eq(shiftSignups.shiftId, shifts.id))
      .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
      .where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, orgId)))
      .limit(10),

    db.query.documents.findMany({
      where: and(eq(documents.documentType, "required"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
      columns: { id: true, name: true },
    }),

    db.query.documentSignatures.findMany({
      where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
      columns: { documentId: true },
    }),

    db.query.importantDates.findMany({
      where: and(
        eq(importantDates.year, year),
        eq(importantDates.isVisible, true),
        gte(importantDates.date, today),
        eq(importantDates.orgId, orgId),
      ),
      orderBy: [asc(importantDates.date)],
      limit: 5,
    }),

    db
      .select({
        id: meetings.id,
        title: meetings.title,
        isMandatory: meetings.isMandatory,
        targetGroup: meetings.targetGroup,
        startsAt: meetingDateOptions.startsAt,
      })
      .from(meetings)
      .leftJoin(meetingDateOptions, eq(meetings.id, meetingDateOptions.meetingId))
      .where(and(eq(meetings.year, year), eq(meetings.isActive, true), eq(meetings.orgId, orgId)))
      .limit(25),

    db.query.meetingRsvps.findMany({
      where: and(eq(meetingRsvps.userId, profileId), eq(meetingRsvps.orgId, orgId)),
      columns: { meetingId: true },
    }),

    getGateStatuses(supabase, profileId),

    db
      .select({ id: shelterAssignments.id, shelterYear: shelters.year })
      .from(shelterAssignments)
      .leftJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
      .where(and(eq(shelterAssignments.userId, profileId), eq(shelterAssignments.orgId, orgId)))
      .limit(1)
      .then((rows) => {
        const sa = rows[0] ?? null;
        if (sa && sa.shelterYear === year) return sa;
        return null;
      })
      .catch((err) => {
        logError(err, { action: "dashboard.shelterAssignment", userId: profileId });
        return null;
      }),

    db.query.campSettings.findMany({
      where: eq(campSettings.orgId, orgId),
      columns: { key: true, value: true },
    }),

    getOnboardingSteps(),
    getYearsAttended(profileId, orgId),
    getLogoProps(),
  ]);

  // Filter shifts to published + future
  const publishedFutureShifts = (shiftsData ?? [])
    .filter((s) => s.isPublished && s.shiftDate && s.shiftDate >= today)
    .slice(0, 3);

  const hasPaidDues = duesStatusRow?.hasPaidBaseDues === true;

  const signedDocIds = new Set(signedDocs.map((s) => s.documentId));
  const pendingDocuments: PendingDocument[] = allRequiredDocs
    .filter((d) => !signedDocIds.has(d.id))
    .map((d) => ({ id: d.id, name: d.name }));
  const unsignedDocsCount = pendingDocuments.length;

  const rsvpedMeetingIds = new Set(myMeetingRsvps.map((r) => r.meetingId));
  const now = new Date();
  const isAdmin = profile.role === "admin" || profile.role === "super_admin";

  // Group flat meeting rows by meeting id (from the left-joined query)
  const meetingMap = new Map<
    string,
    { id: string; title: string; isMandatory: boolean; targetGroup: string; startsAts: string[] }
  >();
  for (const row of upcomingMeetingsRaw ?? []) {
    if (!meetingMap.has(row.id)) {
      meetingMap.set(row.id, { id: row.id, title: row.title, isMandatory: row.isMandatory, targetGroup: row.targetGroup, startsAts: [] });
    }
    if (row.startsAt) {
      meetingMap.get(row.id)?.startsAts.push(row.startsAt);
    }
  }

  const upcomingMeetings = Array.from(meetingMap.values())
    .filter((m) => m.startsAts.some((s) => new Date(s) >= now))
    .filter((m) => {
      if (m.targetGroup === "all_members") return true;
      if (m.targetGroup === "admins") return isAdmin;
      return true;
    })
    .map((m) => ({
      id: m.id,
      title: m.title,
      is_mandatory: m.isMandatory,
      earliest_date: m.startsAts.sort()[0] ?? "",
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
    has_shelter: !!shelterAssignmentData,
  };

  const campSettingsMap: CampSettings = {};
  for (const row of campSettingsRows || []) {
    campSettingsMap[row.key as keyof CampSettings] = row.value;
  }

  const referralLink = `${getCampBranding().appUrl}/apply?ref=${profile.referralCode}`;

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
            firstName={profile.firstName || profile.name?.split(" ")[0] || ""}
            playaName={profile.playaName}
            homeCity={profile.homeCity}
            bio={profile.bio}
            yearsAttended={yearsAttended}
            photoUrl={profile.profilePhotoPath}
          />
        </div>

        {/* Shifts */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <div className="flex flex-row items-center justify-between pb-2">
              <h3 className="font-medium text-sm">Shifts</h3>
              <Calendar className="h-4 w-4 text-base-content/60" />
            </div>
            <div className="font-bold text-2xl">{publishedFutureShifts.length} upcoming</div>
            <Link href="/member/shifts" className="link link-primary h-auto p-0 text-sm">
              View shifts
            </Link>
          </div>
        </div>

        {/* Important Dates */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h3 className="font-medium text-sm">Next Up</h3>
            {importantDatesData && importantDatesData.length > 0 ? (
              <>
                <div className="font-bold text-lg">
                  {new Date(`${importantDatesData[0].date}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </div>
                <p className="text-base-content/60 text-sm">{importantDatesData[0].title}</p>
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
        settings={campSettingsMap}
        pendingDocuments={pendingDocuments}
        cmsSuggestions={cmsOnboardingSteps}
      />

      {/* Camp Readiness Checklist - show if not 100% ready */}
      {gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}

      {/* Dietary Info (only when camp offers meals) */}
      {offersMeals && (
        <DietaryInfoCard
          restrictions={profile.dietaryRestrictions || []}
          otherAllergies={profile.otherAllergies as string | null}
          hasEpipen={profile.hasEpipen || false}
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
