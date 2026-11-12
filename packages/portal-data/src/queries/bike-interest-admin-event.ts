/**
 * The admin bike survey projection for one canonical event (ADR-132, playa-0i3qp.11.3.10).
 *
 * The annual reader (`listAdminBikeInterest`) reads `member_camp_years`; this one reads the
 * event's own rows, so two events in one camp year never mix:
 * - interest, transport and the shelter wizard come from `camp_participation_details`, and
 *   arrival and attendance from `event_participations`;
 * - a confirmed shelter counts only when the shelter belongs to the event;
 * - required documents are the event's own plus the year's shared (`event_id IS NULL`) ones, and
 *   a signature counts only when it was given for this event, the rule the member gates use.
 *
 * Declined and cancelled participations are dropped, as is an explicit `not_attending`.
 *
 * Interim read fallback (playa-0i3qp.24), as in `listBikeInterestForEvent`: for the year's main
 * event, the member's `member_camp_years` answer is used when the details row has none or is older.
 * Other events in the same year read details only, so annual interest never leaks into them.
 */

import { soleMappedEventSql } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  applications,
  campParticipationDetails,
  documentSignatures,
  documents,
  eventParticipations,
  legacyCampYearDetails,
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { prefersYearAnswer } from "../dustjunkie/interest";
import { type AdminBikeInterestRow, hasDocumentContent, withReadiness } from "./bike-interest-admin";

const profileColumns = {
  name: profiles.name,
  email: profiles.email,
  firstName: profiles.firstName,
  lastName: profiles.lastName,
  phone: profiles.phone,
  emergencyContactName: profiles.emergencyContactName,
  emergencyContactPhone: profiles.emergencyContactPhone,
  dietaryRestrictions: profiles.dietaryRestrictions,
  tshirtSize: profiles.tshirtSize,
  onboardingPasswordDone: profiles.onboardingPasswordDone,
};

function listParticipants(orgId: string, eventId: string, year: number) {
  return dbAdmin
    .select({
      userId: eventParticipations.profileId,
      wantsBikeRental: campParticipationDetails.wantsBikeRental,
      bikeTypePreference: campParticipationDetails.bikeTypePreference,
      detailsUpdatedAt: campParticipationDetails.updatedAt,
      yearWantsBikeRental: memberCampYears.wantsBikeRental,
      yearBikeTypePreference: memberCampYears.bikeTypePreference,
      yearUpdatedAt: memberCampYears.updatedAt,
      mainEventId: legacyCampYearDetails.eventId,
      arrivalDate: eventParticipations.arrivalDate,
      attendanceResponse: eventParticipations.attendanceResponse,
      transportMode: campParticipationDetails.transportMode,
      shelterWizardDone: campParticipationDetails.shelterWizardDone,
      profiles: profileColumns,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.participationId, eventParticipations.id),
        eq(campParticipationDetails.eventId, eventId),
        eq(campParticipationDetails.orgId, orgId),
      ),
    )
    .leftJoin(
      legacyCampYearDetails,
      and(
        eq(legacyCampYearDetails.orgId, orgId),
        eq(legacyCampYearDetails.eventId, eventId),
        eq(legacyCampYearDetails.sourceYear, year),
        // Only the year's sole camp-year mapping falls back; two mapped events both read details.
        soleMappedEventSql(orgId, eventId, year),
      ),
    )
    .leftJoin(
      memberCampYears,
      and(
        eq(memberCampYears.userId, eventParticipations.profileId),
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
      ),
    )
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
      ),
    );
}

/** `year` labels the event: it picks the year's shared documents and the main-event fallback row. */
export async function listAdminBikeInterestForEvent(
  orgId: string,
  eventId: string,
  year: number,
): Promise<AdminBikeInterestRow[]> {
  const [participants, confirmed, requiredDocs] = await Promise.all([
    listParticipants(orgId, eventId, year),
    dbAdmin
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .innerJoin(
        shelters,
        and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId), eq(shelters.eventId, eventId)),
      )
      .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"))),
    dbAdmin
      .select({
        id: documents.id,
        content: documents.content,
        filePath: documents.filePath,
        externalUrl: documents.externalUrl,
      })
      .from(documents)
      .where(
        and(
          eq(documents.orgId, orgId),
          or(eq(documents.eventId, eventId), and(isNull(documents.eventId), eq(documents.year, year))),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          eq(documents.documentType, "required"),
        ),
      ),
  ]);
  const requiredIds = requiredDocs.filter(hasDocumentContent).map((document) => document.id);
  const signatures =
    requiredIds.length === 0
      ? []
      : await dbAdmin
          // An anonymous embed signs with no user, on the member's application
          // (playa-0i3qp.11.49): its owner is the application's user. A direct user wins.
          .select({
            userId: sql<string | null>`coalesce(${documentSignatures.userId}, ${applications.userId})`,
            documentId: documentSignatures.documentId,
          })
          .from(documentSignatures)
          .leftJoin(
            applications,
            and(eq(applications.id, documentSignatures.applicationId), eq(applications.orgId, orgId)),
          )
          .where(
            and(
              eq(documentSignatures.orgId, orgId),
              eq(documentSignatures.eventId, eventId),
              inArray(documentSignatures.documentId, requiredIds),
            ),
          );
  const rows = participants.map((row) => {
    // Take both answers from one source so a preference never pairs with the other row's yes/no.
    const fromYear = row.mainEventId !== null && prefersYearAnswer(row);
    return {
      userId: row.userId,
      wantsBikeRental: fromYear ? row.yearWantsBikeRental : row.wantsBikeRental,
      bikeTypePreference: fromYear ? row.yearBikeTypePreference : row.bikeTypePreference,
      arrivalDate: row.arrivalDate,
      attendanceResponse: row.attendanceResponse,
      transportMode: row.transportMode,
      shelterWizardDone: row.shelterWizardDone,
      profiles: row.profiles,
    };
  });
  return withReadiness(rows, { confirmed, requiredIds, signatures });
}
