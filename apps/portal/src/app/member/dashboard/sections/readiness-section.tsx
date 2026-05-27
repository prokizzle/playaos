import Link from "next/link";

import { db } from "@playa-os/db/client";
import {
  campSettings,
  documentSignatures,
  documents,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { getGateStatuses } from "@playa-os/portal-data/gates/server";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { CardSection } from "@playa-os/portal-ui/ui/card-section";
import { CopyButton } from "@playa-os/portal-ui/ui/copy-button";
import { Button } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { UtensilsCrossed } from "lucide-react";

import { CampReadinessChecklist } from "@/components/dashboard/camp-readiness-checklist";
import {
  type CampSettings,
  GettingStartedChecklist,
  type OnboardingStatus,
  type PendingDocument,
} from "@/components/dashboard/getting-started-checklist";
import { getCampBranding, getCampFeatures } from "@/config/camp";

export async function ReadinessSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [profile, duesStatusRow, signedDocs, gateStatuses, shelterAssignmentData, campSettingsRows] =
      await Promise.all([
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
      ]);

    const allRequiredDocs = await db.query.documents.findMany({
      where: and(
        inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
        eq(documents.isActive, true),
        eq(documents.orgId, orgId),
        eq(documents.year, year),
      ),
      columns: { id: true, name: true },
    });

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
        />

        {gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}

        {offersMeals && profile && (
          <CardSection title="Your Dietary Info">
            <DietaryInfoCardContent
              restrictions={(profile.dietaryRestrictions as string[]) || []}
              otherAllergies={profile.otherAllergies as string | null}
              hasEpipen={profile.hasEpipen || false}
            />
          </CardSection>
        )}

        <CardSection title="Your Referral Link">
          <p className="text-base-content/60">Share this link to invite friends to camp</p>
          <div className="flex gap-2">
            <code className="flex-1 overflow-hidden text-ellipsis rounded bg-base-200 px-3 py-2 text-sm">
              {referralLink}
            </code>
            <CopyButton text={referralLink} />
          </div>
        </CardSection>

        {unsignedDocsCount > 0 && (
          <CardSection title="Documents Needed">
            <p className="mb-4 text-base-content/60">
              You have {unsignedDocsCount} document
              {unsignedDocsCount > 1 ? "s" : ""} that need your attention.
            </p>
            <Button asChild variant="primary">
              <Link href="/member/documents">View Documents</Link>
            </Button>
          </CardSection>
        )}
      </>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.readiness" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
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

function DietaryInfoCardContent({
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
    <>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-base-content/60">
          <UtensilsCrossed className="h-4 w-4" />
          <p className="text-sm">The kitchen team uses this to plan meals. Make sure it&apos;s up to date!</p>
        </div>
        <Link href="/member/profile" className="link link-primary text-sm">
          Edit
        </Link>
      </div>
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
    </>
  );
}
