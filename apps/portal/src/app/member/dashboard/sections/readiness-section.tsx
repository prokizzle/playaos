import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getGateStatuses } from "@playa-os/portal-data/gates/server";
import { and, eq } from "drizzle-orm";

import { CampReadinessChecklist } from "@/components/dashboard/camp-readiness-checklist";
import { GettingStartedChecklist } from "@/components/dashboard/getting-started-checklist";
import { getCampFeatures } from "@/config/camp";
import { getRequestEventContext } from "@/lib/request-event-context";
import { buildPortalRequestUrl } from "@/lib/request-origin";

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
    const { profileId, orgId, role } = await requireOrgContext();
    const { year } = await resolveActiveYear(orgId);
    // Event profile saves write event participation, not member_camp_years, so readiness must read
    // the selected event or it reports stale (or another event's) dates and transport.
    const selectedEvent = await getRequestEventContext({ orgId, profileId, role }, "read_member_event");

    const [profile, hasPaidDues, docsRaw, gateStatuses, shelterAssignmentData, campSettingsMap] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { role: true, referralCode: true, dietaryRestrictions: true, otherAllergies: true, hasEpipen: true },
      }),
      hasPaidBaseDues(profileId, orgId, year),
      fetchRequiredAndSignedDocs(profileId, orgId, year),
      getGateStatuses(profileId, orgId, selectedEvent?.id),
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

async function buildReferralUrl(referralCode: string | null): Promise<string | null> {
  if (!referralCode) return null;
  const h = await headers();
  return buildPortalRequestUrl(h, `/apply?ref=${encodeURIComponent(referralCode)}`);
}
