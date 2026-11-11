import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import {
  addOns,
  campParticipationDetails,
  commitments,
  eventDuesPreferences,
  eventMemberDuesStatus,
  eventParticipations,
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
import { definitionScope } from "@playa-os/portal-data/dues/definition-scope";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { getMemberCommitmentValues } from "@/app/member/commitments/queries";
import { getOrgContent } from "@/lib/content/get-org-content";

/** Annual path (no event for the year): the member's transport from the year's member_camp_years row. */
function loadAnnualTransportRow(orgId: string, userId: string, year: number) {
  return dbAdmin.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
    columns: { transportMode: true },
  });
}

/** Fetch every raw row the pay-dues page needs, in parallel. */
export async function loadPayDuesRows({
  orgId,
  userId,
  year,
  eventId,
}: {
  orgId: string;
  userId: string;
  year: number;
  eventId?: string;
}) {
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
    eventDuesPreferenceRow,
  ] = await Promise.all([
    getOrgContent(orgId, DUES_PERKS_CONTENT_KEY),

    getOrgContent(orgId, DUES_SECTIONS_CONTENT_KEY),

    eventId
      ? dbAdmin
          .select({ hasPaidBaseDues: eventMemberDuesStatus.hasPaidBaseDues })
          .from(eventMemberDuesStatus)
          .where(
            and(
              eq(eventMemberDuesStatus.userId, userId),
              eq(eventMemberDuesStatus.eventId, eventId),
              eq(eventMemberDuesStatus.orgId, orgId),
            ),
          )
          .limit(1)
          .then((rows) => rows[0])
      : dbAdmin
          .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
          .from(memberDuesStatus)
          .where(
            and(
              eq(memberDuesStatus.userId, userId),
              eq(memberDuesStatus.year, year),
              eq(memberDuesStatus.orgId, orgId),
            ),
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
        eventId ? eq(shelters.eventId, eventId) : and(eq(shelters.year, year), isNull(shelters.eventId)),
        eq(shelters.orgId, orgId),
      ),
      columns: { id: true },
    }),

    dbAdmin.query.scholarships.findFirst({
      where: and(
        eq(scholarships.userId, userId),
        eventId ? eq(scholarships.eventId, eventId) : and(eq(scholarships.year, year), isNull(scholarships.eventId)),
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
          eventId
            ? eq(givebutterWidgets.eventId, eventId)
            : and(eq(givebutterWidgets.year, year), isNull(givebutterWidgets.eventId)),
          eq(givebutterWidgets.isActive, true),
          eq(givebutterWidgets.orgId, orgId),
        ),
      ),

    eventId
      ? dbAdmin
          .select({ transportMode: campParticipationDetails.transportMode })
          .from(eventParticipations)
          .innerJoin(
            campParticipationDetails,
            and(
              eq(campParticipationDetails.orgId, eventParticipations.orgId),
              eq(campParticipationDetails.eventId, eventParticipations.eventId),
              eq(campParticipationDetails.participationId, eventParticipations.id),
            ),
          )
          .where(
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, eventId),
              eq(eventParticipations.profileId, userId),
            ),
          )
          .then((rows) => rows[0])
      : loadAnnualTransportRow(orgId, userId, year),

    dbAdmin
      .select({
        id: commitments.id,
        name: commitments.name,
        eventId: commitments.eventId,
        displayName: commitments.displayName,
        description: commitments.description,
        dataType: commitments.dataType,
        minValue: commitments.minValue,
        maxValue: commitments.maxValue,
      })
      .from(commitments)
      .where(
        and(
          eq(commitments.orgId, orgId),
          definitionScope(commitments, { eventId, year }),
          eq(commitments.isActive, true),
        ),
      ),

    getMemberCommitmentValues(orgId, userId, year, eventId),

    dbAdmin
      .select({ id: memberAddOns.addOnId })
      .from(memberAddOns)
      .where(
        and(
          eq(memberAddOns.memberId, userId),
          eq(memberAddOns.orgId, orgId),
          eventId ? eq(memberAddOns.eventId, eventId) : and(eq(memberAddOns.year, year), isNull(memberAddOns.eventId)),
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
      .where(
        and(
          eventId ? eq(feeTiers.eventId, eventId) : and(eq(feeTiers.year, year), isNull(feeTiers.eventId)),
          eq(feeTiers.isActive, true),
          eq(feeTiers.orgId, orgId),
        ),
      ),

    dbAdmin
      .select({ id: addOns.id, displayName: addOns.displayName })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), definitionScope(addOns, { eventId, year }), eq(addOns.isActive, true))),

    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { contactEmail: true },
    }),

    eventId
      ? dbAdmin
          .select({ name: feeTiers.name })
          .from(eventDuesPreferences)
          .innerJoin(
            feeTiers,
            and(
              eq(feeTiers.orgId, eventDuesPreferences.orgId),
              eq(feeTiers.eventId, eventDuesPreferences.eventId),
              eq(feeTiers.id, eventDuesPreferences.feeTierId),
            ),
          )
          .where(
            and(
              eq(eventDuesPreferences.orgId, orgId),
              eq(eventDuesPreferences.eventId, eventId),
              eq(eventDuesPreferences.profileId, userId),
            ),
          )
          .then((rows) => rows[0])
      : Promise.resolve(undefined),
  ]);

  return {
    perksRow,
    sectionsRow,
    duesStatusRow,
    profileRow,
    eventDuesPreferenceRow,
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
