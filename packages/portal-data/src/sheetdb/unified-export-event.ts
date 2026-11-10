import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventDailyHeadcount,
  eventMemberDuesStatus,
  eventParticipations,
  legacyCampYearDetails,
  menuItems,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { type AnyColumn, and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";

import type { ScopedExportSources } from "./unified-export";

/**
 * Rows of a year-and-event table that belong to the event: stamped with it, or legacy year-keyed
 * rows (no `event_id`) whose year is this event's camp-year provenance
 * (`legacy_camp_year_details.source_year`), the rule important dates use (ADR-128). The
 * provenance subquery is pinned to `orgId`. Another event of the same year never matches: a year's
 * legacy rows map to the one event that was backfilled from it.
 */
export function eventOrLegacyYearRows(
  table: { eventId: AnyColumn; year: AnyColumn },
  orgId: string,
  eventId: string,
): SQL {
  const legacyYearMatches = sql`exists (
    select 1 from ${legacyCampYearDetails} lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${eventId} and lcy.source_year = ${table.year}
  )`;
  return sql`(${table.eventId} = ${eventId} or (${table.eventId} is null and ${legacyYearMatches}))`;
}

/**
 * The event path of the unified Google Sheets export (ADR-132): the same scoped rows as the
 * annual path, read from one event's participations, shelters, shifts, dues, headcount and menu.
 * Every query and join is bounded by both `orgId` and `eventId` (shelters, shifts and menu items
 * also take the event's legacy year-keyed rows), so a second event in the same year never reaches
 * the sheet. Declined and cancelled participations are left out, as they are
 * everywhere a member can see the event.
 */
export async function readEventExportSources(orgId: string, eventId: string): Promise<ScopedExportSources> {
  const [campYears, assignments, shiftSignupRows, dues, headcounts, menu, shelterRows] = await Promise.all([
    dbAdmin
      .select({
        userId: eventParticipations.profileId,
        ticketStatus: campParticipationDetails.ticketStatus,
        arrivalDate: eventParticipations.arrivalDate,
        arrivalTime: campParticipationDetails.arrivalTime,
        departureDate: eventParticipations.departureDate,
        departureTime: campParticipationDetails.departureTime,
        transportMode: campParticipationDetails.transportMode,
        departureTransportMode: campParticipationDetails.departureTransportMode,
        attendanceResponse: eventParticipations.attendanceResponse,
        wantsBikeRental: campParticipationDetails.wantsBikeRental,
        bikeTypePreference: campParticipationDetails.bikeTypePreference,
        cookOrCleanPreference: campParticipationDetails.cookOrCleanPreference,
        isBuildWeek: campParticipationDetails.isBuildCrew,
        isStrike: campParticipationDetails.isStrikeCrew,
        hasWillCallTicket: campParticipationDetails.hasWillCallTicket,
        ticketConfirmationNumber: campParticipationDetails.ticketConfirmationNumber,
        ticketNotes: campParticipationDetails.ticketNotes,
        vehiclePassStatus: campParticipationDetails.vehiclePassStatus,
        dietaryRestrictions: eventParticipations.dietaryRestrictions,
      })
      .from(eventParticipations)
      .leftJoin(
        campParticipationDetails,
        and(
          eq(campParticipationDetails.participationId, eventParticipations.id),
          eq(campParticipationDetails.orgId, orgId),
          eq(campParticipationDetails.eventId, eventId),
        ),
      )
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, eventId),
          inArray(eventParticipations.status, MEMBER_VISIBLE_PARTICIPATION_STATUSES),
        ),
      ),

    dbAdmin
      .select({
        userId: shelterAssignments.userId,
        shelterId: shelterAssignments.shelterId,
        isOwner: shelterAssignments.isOwner,
        status: shelterAssignments.status,
        shelterName: shelters.name,
        shelterType: shelters.shelterType,
        shelterRvLengthFt: shelters.rvLengthFt,
        shelterYear: shelters.year,
        profileName: profiles.name,
      })
      .from(shelterAssignments)
      .innerJoin(
        shelters,
        and(
          eq(shelterAssignments.shelterId, shelters.id),
          eq(shelters.orgId, orgId),
          eventOrLegacyYearRows(shelters, orgId, eventId),
        ),
      )
      .innerJoin(profiles, and(eq(shelterAssignments.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"))),

    dbAdmin
      .select({
        userId: shiftSignups.userId,
        status: shiftSignups.status,
        shiftDate: shifts.shiftDate,
        shiftTypeName: shiftTypes.name,
        shiftYear: shifts.year,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(shiftSignups)
      .innerJoin(
        shifts,
        and(
          eq(shiftSignups.shiftId, shifts.id),
          eq(shifts.orgId, orgId),
          eventOrLegacyYearRows(shifts, orgId, eventId),
        ),
      )
      .innerJoin(shiftTypes, and(eq(shifts.shiftTypeId, shiftTypes.id), eq(shiftTypes.orgId, orgId)))
      .innerJoin(profiles, and(eq(shiftSignups.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(and(eq(shiftSignups.orgId, orgId), eq(shiftSignups.status, "confirmed"))),

    dbAdmin
      .select({
        userId: eventMemberDuesStatus.userId,
        hasPaidBaseDues: eventMemberDuesStatus.hasPaidBaseDues,
        hasPaidRvDues: eventMemberDuesStatus.hasPaidRvDues,
        totalPaid: eventMemberDuesStatus.totalPaid,
        ownsRvShelter: eventMemberDuesStatus.ownsRvShelter,
        rvAmperage: eventMemberDuesStatus.rvAmperage,
        rvType: eventMemberDuesStatus.rvType,
      })
      .from(eventMemberDuesStatus)
      .where(and(eq(eventMemberDuesStatus.orgId, orgId), eq(eventMemberDuesStatus.eventId, eventId))),

    dbAdmin
      .select({
        dateValue: eventDailyHeadcount.dateValue,
        totalPresent: eventDailyHeadcount.totalPresent,
        vegans: eventDailyHeadcount.vegans,
        vegetarians: eventDailyHeadcount.vegetarians,
        glutenFree: eventDailyHeadcount.glutenFree,
        dairyFree: eventDailyHeadcount.dairyFree,
        nutAllergies: eventDailyHeadcount.nutAllergies,
      })
      .from(eventDailyHeadcount)
      .where(and(eq(eventDailyHeadcount.orgId, orgId), eq(eventDailyHeadcount.eventId, eventId)))
      .orderBy(asc(eventDailyHeadcount.dateValue)),

    dbAdmin
      .select({
        date: menuItems.date,
        mealType: menuItems.mealType,
        name: menuItems.name,
        description: menuItems.description,
        perCapitaQuantity: menuItems.perCapitaQuantity,
      })
      .from(menuItems)
      .where(and(eq(menuItems.orgId, orgId), eventOrLegacyYearRows(menuItems, orgId, eventId)))
      .orderBy(asc(menuItems.date), asc(menuItems.mealType)),

    dbAdmin
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
        rvLengthFt: shelters.rvLengthFt,
        rvAmperage: shelters.rvAmperage,
        maxOccupants: shelters.maxOccupants,
      })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), eventOrLegacyYearRows(shelters, orgId, eventId)))
      .orderBy(asc(shelters.shelterType), asc(shelters.name)),
  ]);

  return { campYears, assignments, shiftSignups: shiftSignupRows, dues, headcounts, menu, shelters: shelterRows };
}
