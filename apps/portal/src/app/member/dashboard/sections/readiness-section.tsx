import { headers } from "next/headers";

import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getGateStatuses } from "@playa-os/portal-data/gates/server";
import { and, eq } from "drizzle-orm";

import { CampReadinessChecklist } from "@/components/dashboard/camp-readiness-checklist";
import { GettingStartedChecklist } from "@/components/dashboard/getting-started-checklist";
import { getCampFeatures } from "@/config/camp";

import { DietaryInfo } from "../components/dietary-info";
import { DocumentsNeededCta } from "../components/documents-needed-cta";
import { ReferralLink } from "../components/referral-link";
import { withSectionBoundary } from "../lib/with-section-boundary";
import { resolveActiveYear } from "../queries/active-year";
import { getCampSettingsMap } from "../queries/camp-settings";
import { fetchRequiredAndSignedDocs } from "../queries/documents";
import { hasPaidBaseDues } from "../queries/dues";
import { getCurrentShelterAssignment } from "../queries/shelter";
import { computeOnboardingStatus } from "../selectors/onboarding-status";
import { mapPendingDocuments } from "../selectors/pending-documents";

export function ReadinessSection() {
  return withSectionBoundary("dashboard.member.readiness", async () => {
    const { profileId, orgId } = await requireOrgContext();
    const { year } = await resolveActiveYear(orgId);

    const [profile, hasPaidDues, docsRaw, gateStatuses, shelterAssignmentData, campSettingsMap] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { role: true, referralCode: true, dietaryRestrictions: true, otherAllergies: true, hasEpipen: true },
      }),
      hasPaidBaseDues(profileId, orgId, year),
      fetchRequiredAndSignedDocs(profileId, orgId, year),
      getGateStatuses(profileId, orgId),
      getCurrentShelterAssignment(profileId, orgId, year),
      getCampSettingsMap(orgId),
    ]);

    const { pendingDocuments } = mapPendingDocuments(docsRaw.required, docsRaw.signed);
    const onboardingStatus = computeOnboardingStatus({
      gateStatuses,
      hasPaidDues,
      hasShelter: !!shelterAssignmentData,
    });

    const { offersMeals } = getCampFeatures();
    const referralUrl = await buildReferralUrl(profile?.referralCode ?? null);

    return (
      <>
        <GettingStartedChecklist
          status={onboardingStatus}
          settings={campSettingsMap}
          pendingDocuments={pendingDocuments}
        />

        {gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}

        {offersMeals && profile && (
          <DietaryInfo
            restrictions={(profile.dietaryRestrictions as string[]) ?? []}
            otherAllergies={profile.otherAllergies}
            hasEpipen={profile.hasEpipen ?? false}
          />
        )}

        {referralUrl && <ReferralLink url={referralUrl} />}

        <DocumentsNeededCta count={pendingDocuments.length} />
      </>
    );
  });
}

/**
 * Build the camp's referral link from the live request headers. Mirrors the
 * approach in `apps/portal/src/app/member/referrals/page.tsx`: the portal is
 * multi-tenant, so an env-based URL (`getCampBranding().appUrl`) would leak
 * the VERCEL_URL fallback under SSR.
 */
async function buildReferralUrl(referralCode: string | null): Promise<string | null> {
  if (!referralCode) return null;
  const h = await headers();
  const rawHost = h.get("host") ?? "";
  const isDev = rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1") || rawHost.includes(".local");
  const orgHost = h.get("x-org-host") ?? "";
  const linkHost = isDev ? rawHost : orgHost || rawHost;
  const forwardedProto = h.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProto || (isDev && rawHost.includes(":") ? "http" : "https");
  return `${protocol}://${linkHost}/apply?ref=${encodeURIComponent(referralCode)}`;
}
