import Link from "next/link";

import { and, eq } from "drizzle-orm";
import { Copy, FileText, UtensilsCrossed } from "lucide-react";

import { CampReadinessChecklist } from "@/components/dashboard/camp-readiness-checklist";
import {
  type CampSettings,
  GettingStartedChecklist,
  type OnboardingStatus,
  type PendingDocument,
} from "@/components/dashboard/getting-started-checklist";
import { getCampBranding, getCampFeatures } from "@/config/camp";
import { requireOrgContext } from "@/lib/auth/clerk";
import { getOnboardingSteps } from "@/lib/cms";
import { db } from "@/lib/drizzle";
import {
  campSettings,
  documentSignatures,
  documents,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shelters,
} from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getGateStatuses } from "@/lib/gates/server";

export async function ReadinessSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const [
      profile,
      duesStatusRow,
      allRequiredDocs,
      signedDocs,
      gateStatuses,
      shelterAssignmentData,
      campSettingsRows,
      cmsOnboardingSteps,
    ] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { role: true, referralCode: true, dietaryRestrictions: true, otherAllergies: true, hasEpipen: true },
      }),
      db
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, profileId),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
      db.query.documents.findMany({
        where: and(eq(documents.documentType, "required"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
        columns: { id: true, name: true },
      }),
      db.query.documentSignatures.findMany({
        where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
        columns: { documentId: true },
      }),
      getGateStatuses(profileId, orgId),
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
    ]);

    const hasPaidDues = duesStatusRow?.hasPaidBaseDues === true;
    const signedDocIds = new Set(signedDocs.map((s) => s.documentId));
    const pendingDocuments: PendingDocument[] = allRequiredDocs
      .filter((d) => !signedDocIds.has(d.id))
      .map((d) => ({ id: d.id, name: d.name }));
    const unsignedDocsCount = pendingDocuments.length;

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

    const { offersMeals } = getCampFeatures();
    const referralLink = `${getCampBranding().appUrl}/apply?ref=${profile?.referralCode}`;

    return (
      <>
        <GettingStartedChecklist
          status={onboardingStatus}
          settings={campSettingsMap}
          pendingDocuments={pendingDocuments}
          cmsSuggestions={cmsOnboardingSteps}
        />

        {gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}

        {offersMeals && profile && (
          <DietaryInfoCard
            restrictions={(profile.dietaryRestrictions as string[]) || []}
            otherAllergies={profile.otherAllergies as string | null}
            hasEpipen={profile.hasEpipen || false}
          />
        )}

        {/* Referral Link */}
        <div className="card bg-base-100 shadow-sm">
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

        {/* Documents Needed */}
        {unsignedDocsCount > 0 && (
          <div className="card bg-base-100 shadow-sm">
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
      </>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.readiness" });
    return null;
  }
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
    <div className="card bg-base-100 shadow-sm">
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
