import { dbAdmin } from "@playa-os/db/client";
import {
  adminTeamsExistInScope,
  formatAdminTeamLabel,
  getAdminTeamNamesByProfile,
  getAnnualMemberDuesStatus,
} from "@playa-os/db/queries";
import {
  adminGoogleTokens,
  campParticipationDetails,
  documentSignatures,
  documents,
  duesPayments,
  eventMemberDuesStatus,
  eventParticipations,
  interviewers,
  memberCampYears,
  payments,
  profiles,
  shelters,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, eq, ilike, inArray, isNotNull, isNull, or } from "drizzle-orm";

import { isAdminRole } from "../contracts/profile-role";
import { RV_SHELTER_TYPES } from "../contracts/shelters";
import { memberOwnsSignature } from "../documents/event-signature";
import { eventRequiredDocumentSql } from "../documents/member-document-scope";
import {
  isEventCampLogisticsEnabled,
  isEventKitchenEnabled,
  loadEventCapabilityContext,
} from "../members/event-requirement-status";
import type { ResolvedReadScope } from "../org/resolved-read-scope";
import { checkAllGates, type GateCheckInput } from "./index";

/**
 * The waivers a member must sign in the scope. For an event: the member gate's document rule
 * (`memberRequiredDocumentScope`), the event's waivers plus its year's reusable (event-less) ones for
 * a member with an application to the event, as the bulk readiness read applies it. The annual scope
 * reads the year's event-less waivers.
 */
function waiverDocumentScope(scope: ResolvedReadScope, orgId: string, profileId: string) {
  // The annual arm reads the year's event-less waivers, as bulk.ts does (playa-0i3qp.11.122).
  return scope.kind === "event"
    ? eventRequiredDocumentSql(documents, { orgId, eventId: scope.eventId, year: scope.year, profileId })
    : and(isNull(documents.eventId), eq(documents.year, scope.year));
}

const WAIVER_DOCUMENT = or(
  eq(documents.documentType, "waiver"),
  and(eq(documents.documentType, "required"), ilike(documents.name, "%waiver%")),
);

/**
 * A signed waiver in the scope. For an event, only a signature made for this event counts, as bulk
 * readiness (`fetchEventMemberReadiness`) reads it. The `sync_document_signature_event_id` trigger
 * copies the signature's event from its document or application, so a same-year event B waiver never
 * satisfies event A. A legacy null-event signature stays legacy until provenance backfill assigns its
 * event (ADR-128).
 */
function signedWaiverScope(scope: ResolvedReadScope, orgId: string, profileId: string) {
  const documentScope = waiverDocumentScope(scope, orgId, profileId);
  return scope.kind === "event" ? and(eq(documentSignatures.eventId, scope.eventId), documentScope) : documentScope;
}

/**
 * Fetch gate check input for one member in the caller's resolved scope (ADR-132,
 * playa-0i3qp.11.4.8). An event scope reads the event's participation dates, dues, waiver
 * signature, RV shelter and admin teams; the annual scope reads `scope.year`'s event-less rows. No
 * year comes from the active camp year or the clock.
 */
export async function fetchGateCheckInput(
  profileId: string,
  orgId: string,
  scope: ResolvedReadScope,
): Promise<GateCheckInput> {
  const eventId = scope.kind === "event" ? scope.eventId : undefined;
  const year = scope.year;

  // Fetch profile for status and admin fields
  const profile = await dbAdmin
    .select({
      name: profiles.name,
      phone: profiles.phone,
      emergencyContactName: profiles.emergencyContactName,
      emergencyContactPhone: profiles.emergencyContactPhone,
      dietaryRestrictions: profiles.dietaryRestrictions,
      tshirtSize: profiles.tshirtSize,
      role: profiles.role,
    })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1)
    .then((rows) => rows[0] ?? null);

  const adminTeamNames = await getAdminTeamNamesByProfile(
    orgId,
    eventId ? { kind: "event", eventId } : { kind: "annual", year },
    [profileId],
  );

  // Fetch year-scoped fields from member_camp_years
  const campYear = eventId
    ? await dbAdmin.query.eventParticipations
        .findFirst({
          where: and(
            eq(eventParticipations.profileId, profileId),
            eq(eventParticipations.orgId, orgId),
            eq(eventParticipations.eventId, eventId),
            // A declined or cancelled row keeps its answers but is not attending.
            inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
          ),
          columns: { id: true, arrivalDate: true, departureDate: true },
        })
        .then(async (participation) => {
          if (!participation) return null;
          const details = await dbAdmin.query.campParticipationDetails.findFirst({
            where: and(
              eq(campParticipationDetails.orgId, orgId),
              eq(campParticipationDetails.eventId, eventId),
              eq(campParticipationDetails.participationId, participation.id),
            ),
            columns: { transportMode: true },
          });
          return { ...participation, transportMode: details?.transportMode ?? null };
        })
    : await dbAdmin
        .select({
          arrivalDate: memberCampYears.arrivalDate,
          departureDate: memberCampYears.departureDate,
          transportMode: memberCampYears.transportMode,
        })
        .from(memberCampYears)
        .where(
          and(eq(memberCampYears.userId, profileId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null);

  // Dues: the event's event_member_dues_status, or the annual year's dues lines
  const duesStatus = eventId
    ? {
        // The event's own base-dues state (event_member_dues_status), never hard-coded unpaid.
        hasPaidBaseDues:
          (
            await dbAdmin
              .select({ hasPaidBaseDues: eventMemberDuesStatus.hasPaidBaseDues })
              .from(eventMemberDuesStatus)
              .where(
                and(
                  eq(eventMemberDuesStatus.orgId, orgId),
                  eq(eventMemberDuesStatus.eventId, eventId),
                  eq(eventMemberDuesStatus.userId, profileId),
                ),
              )
              .limit(1)
          )[0]?.hasPaidBaseDues === true,
        hasPaidRvDues:
          (
            await dbAdmin
              .select({ id: duesPayments.id })
              .from(duesPayments)
              .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, duesPayments.orgId)))
              .where(
                and(
                  eq(duesPayments.userId, profileId),
                  eq(duesPayments.orgId, orgId),
                  eq(duesPayments.eventId, eventId),
                  inArray(duesPayments.duesType, ["rv_30amp", "rv_50amp"]),
                  eq(duesPayments.refunded, false),
                  eq(payments.paymentStatus, "succeeded"),
                  isNull(payments.refundedAt),
                ),
              )
              .limit(1)
          ).length > 0,
      }
    : // The scope year's annual dues, as the bulk read counts them. member_dues_status carries only
      // the latest active year, so it has no row for any other year (playa-0i3qp.11.123).
      ((await getAnnualMemberDuesStatus(orgId, profileId, year)) ?? null);

  // Check for signed waiver (legacy required docs or generated waiver docs)
  const signedWaiver = await dbAdmin
    .select({ id: documents.id })
    .from(documents)
    .innerJoin(
      documentSignatures,
      and(
        eq(documentSignatures.documentId, documents.id),
        // The member's own signature, or an embed signature on their application (playa-0i3qp.11.49).
        memberOwnsSignature(orgId, profileId),
        eq(documentSignatures.orgId, orgId),
      ),
    )
    .where(
      and(
        signedWaiverScope(scope, orgId, profileId),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        WAIVER_DOCUMENT,
        eq(documents.orgId, orgId),
      ),
    )
    .limit(1);

  // On an event, the waiver gate applies only when the member has a published waiver to sign, as the
  // bulk read's waiver_applicable. The annual view always asks for one.
  const waiverApplicable = eventId
    ? (
        await dbAdmin
          .select({ id: documents.id })
          .from(documents)
          .where(
            and(
              eq(documents.orgId, orgId),
              waiverDocumentScope(scope, orgId, profileId),
              eq(documents.isActive, true),
              isNotNull(documents.publishedAt),
              WAIVER_DOCUMENT,
            ),
          )
          .limit(1)
      ).length > 0
    : undefined;

  // Check if user OWNS an RV shelter (not just assigned to one)
  // This is the key distinction: RV dues only required for the shelter OWNER
  const ownedRvShelter = await dbAdmin
    .select({ id: shelters.id, rvLengthFt: shelters.rvLengthFt, rvAmperage: shelters.rvAmperage })
    .from(shelters)
    .where(
      and(
        eq(shelters.ownerUserId, profileId),
        inArray(shelters.shelterType, RV_SHELTER_TYPES),
        // The annual arm reads the year's event-less shelters, as bulk.ts does (playa-0i3qp.11.104).
        eventId ? eq(shelters.eventId, eventId) : and(isNull(shelters.eventId), eq(shelters.year, year)),
        eq(shelters.orgId, orgId),
      ),
    )
    // Deterministic when a member owns more than one RV; bulk.ts picks the same (playa-0i3qp.11.120).
    .orderBy(shelters.id)
    .limit(1);

  // Check if user is admin and has interviewer setup
  const isAdmin = isAdminRole(profile?.role);
  // On an event, the admin-title gate applies only when the event has a team to join, as the bulk
  // read's admin_teams_applicable (same predicate: the event's teams, plus legacy year teams only
  // for the year's sole mapped event). The annual view always asks for one.
  const adminTeamsApplicable =
    isAdmin && eventId ? await adminTeamsExistInScope(orgId, { kind: "event", eventId }) : undefined;
  let hasInterviewerSetup = false;

  if (isAdmin) {
    // Check if they have interviewer record with scheduling configured
    const interviewer = await dbAdmin
      .select({
        externalSchedulingUrl: interviewers.externalSchedulingUrl,
        schedulingType: interviewers.schedulingType,
      })
      .from(interviewers)
      .where(and(eq(interviewers.userId, profileId), eq(interviewers.isActive, true), eq(interviewers.orgId, orgId)))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    if (interviewer) {
      const schedulingType = interviewer.schedulingType ?? "google";
      const hasExternal = !!interviewer.externalSchedulingUrl;

      if (schedulingType === "google") {
        // Check admin_google_tokens for Google connection
        const tokens = await dbAdmin
          .select({ userId: adminGoogleTokens.userId })
          .from(adminGoogleTokens)
          .where(and(eq(adminGoogleTokens.userId, profileId), eq(adminGoogleTokens.orgId, orgId)))
          .limit(1)
          .then((rows) => rows[0] ?? null);
        hasInterviewerSetup = !!tokens;
      } else if (schedulingType === "manual") {
        hasInterviewerSetup = true;
      } else {
        hasInterviewerSetup = hasExternal;
      }
    }
  }

  // Get RV dimensions from owned shelter (if any)
  const ownedRv = ownedRvShelter[0] ?? null;

  // Event view: shirt size follows camp logistics, dietary follows the kitchen. Annual view asks for both.
  const capability = eventId ? await loadEventCapabilityContext(orgId, eventId) : undefined;

  return {
    // Dues status (binary)
    hasPaidBaseDues: duesStatus?.hasPaidBaseDues ?? false,
    hasPaidRvDues: duesStatus?.hasPaidRvDues ?? false,
    ownsRvShelter: ownedRvShelter.length > 0,
    // Documents
    hasSignedWaiver: signedWaiver.length > 0,
    waiverApplicable,
    // Profile dates (from member_camp_years)
    arrivalDate: campYear?.arrivalDate ?? null,
    departureDate: campYear?.departureDate ?? null,
    // RV dimensions (from owned shelter, for placement)
    rvLengthFt: ownedRv?.rvLengthFt ?? null,
    rvAmperage: ownedRv?.rvAmperage ?? null,
    // Profile fields
    name: profile?.name ?? null,
    phone: profile?.phone ?? null,
    emergencyContactName: profile?.emergencyContactName ?? null,
    emergencyContactPhone: profile?.emergencyContactPhone ?? null,
    dietaryRestrictions: profile?.dietaryRestrictions ?? null,
    dietaryApplicable: capability ? isEventKitchenEnabled(capability) : true,
    tshirtSize: profile?.tshirtSize ?? null,
    tshirtSizeApplicable: capability ? isEventCampLogisticsEnabled(capability) : true,
    transportMode: campYear?.transportMode ?? null,
    // Admin fields
    isAdmin,
    adminTitle: formatAdminTeamLabel(adminTeamNames.get(profileId)),
    adminTeamsApplicable,
    hasInterviewerSetup,
  };
}

/** Gate statuses for one member in the caller's resolved scope. */
export async function getGateStatuses(profileId: string, orgId: string, scope: ResolvedReadScope) {
  const input = await fetchGateCheckInput(profileId, orgId, scope);
  return checkAllGates(input);
}
