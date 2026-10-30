import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import {
  addOns,
  commitments,
  feeTiers,
  givebutterIntegrations,
  givebutterWidgets,
  memberAddOns,
  memberCampYears,
  memberDuesStatus,
  organizations,
  profiles,
  scholarships,
  shelters,
} from "@playa-os/db/schema";
import { DUES_PERKS_CONTENT_KEY, DUES_SECTIONS_CONTENT_KEY } from "@playa-os/portal-data/contracts/dues-perks";
import { RV_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { getMemberCommitmentValues } from "@/app/member/commitments/actions";
import { getOrgContent } from "@/lib/content/get-org-content";

/** Fetch every raw row the pay-dues page needs, in parallel. */
export async function loadPayDuesRows({ orgId, userId, year }: { orgId: string; userId: string; year: number }) {
  const [
    perksRow,
    sectionsRow,
    duesStatusRow,
    profileRow,
    rvShelterRow,
    scholarshipRow,
    givebutterIntegrationRow,
    widgetRowsList,
    campYearRow,
    commitmentDefRows,
    memberCommitmentValues,
    purchasedAddOnRows,
    tierRuleRows,
    addOnDefs,
    orgRow,
  ] = await Promise.all([
    getOrgContent(orgId, DUES_PERKS_CONTENT_KEY),

    getOrgContent(orgId, DUES_SECTIONS_CONTENT_KEY),

    dbAdmin
      .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
      .from(memberDuesStatus)
      .where(
        and(eq(memberDuesStatus.userId, userId), eq(memberDuesStatus.year, year), eq(memberDuesStatus.orgId, orgId)),
      )
      .limit(1)
      .then((rows) => rows[0]),

    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      columns: { id: true, selectedDuesTier: true },
    }),

    dbAdmin.query.shelters.findFirst({
      where: and(
        eq(shelters.ownerUserId, userId),
        inArray(shelters.shelterType, RV_SHELTER_TYPES),
        eq(shelters.year, year),
        eq(shelters.orgId, orgId),
      ),
      columns: { id: true },
    }),

    dbAdmin.query.scholarships.findFirst({
      where: and(
        eq(scholarships.userId, userId),
        eq(scholarships.year, year),
        eq(scholarships.status, "assigned"),
        eq(scholarships.orgId, orgId),
      ),
      columns: { id: true, promoCode: true, discountAmount: true, status: true },
    }),

    dbAdmin.query.givebutterIntegrations.findFirst({
      where: and(eq(givebutterIntegrations.orgId, orgId), eq(givebutterIntegrations.isActive, true)),
      columns: { widgetAccountId: true },
    }),

    dbAdmin
      .select({
        id: givebutterWidgets.id,
        category: givebutterWidgets.category,
        tier_key: givebutterWidgets.tierKey,
        widget_id: givebutterWidgets.widgetId,
        label: givebutterWidgets.label,
        is_active: givebutterWidgets.isActive,
        year: givebutterWidgets.year,
      })
      .from(givebutterWidgets)
      .where(
        and(
          eq(givebutterWidgets.year, year),
          eq(givebutterWidgets.isActive, true),
          eq(givebutterWidgets.orgId, orgId),
          isNull(givebutterWidgets.eventId),
        ),
      ),

    dbAdmin.query.memberCampYears.findFirst({
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
      columns: { transportMode: true },
    }),

    dbAdmin
      .select({
        id: commitments.id,
        name: commitments.name,
        displayName: commitments.displayName,
        description: commitments.description,
        dataType: commitments.dataType,
        minValue: commitments.minValue,
        maxValue: commitments.maxValue,
      })
      .from(commitments)
      .where(and(eq(commitments.orgId, orgId), eq(commitments.year, year), eq(commitments.isActive, true))),

    getMemberCommitmentValues(orgId, userId, year),

    dbAdmin
      .select({ id: memberAddOns.addOnId })
      .from(memberAddOns)
      .where(
        and(
          eq(memberAddOns.memberId, userId),
          eq(memberAddOns.orgId, orgId),
          eq(memberAddOns.year, year),
          eq(memberAddOns.status, "purchased"),
        ),
      ),

    // Parallel raw query for eligibility rules — getDuesTiers doesn't return them.
    dbAdmin
      .select({
        id: feeTiers.id,
        name: feeTiers.name,
        eligibilityRules: feeTiers.eligibilityRules,
      })
      .from(feeTiers)
      .where(and(eq(feeTiers.year, year), eq(feeTiers.isActive, true), eq(feeTiers.orgId, orgId))),

    dbAdmin
      .select({ id: addOns.id, displayName: addOns.displayName })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), eq(addOns.year, year), eq(addOns.isActive, true))),

    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { contactEmail: true },
    }),
  ]);

  return {
    perksRow,
    sectionsRow,
    duesStatusRow,
    profileRow,
    rvShelterRow,
    scholarshipRow,
    givebutterIntegrationRow,
    widgetRowsList,
    campYearRow,
    commitmentDefRows,
    memberCommitmentValues,
    purchasedAddOnRows,
    tierRuleRows,
    addOnDefs,
    orgRow,
  };
}

/** Raw rows the pay-dues view-model is assembled from. */
export type PayDuesRows = Awaited<ReturnType<typeof loadPayDuesRows>>;
