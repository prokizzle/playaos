import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  eventRequirementCompletions,
  eventRequirements,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";
import {
  isEventCampLogisticsEnabled,
  isEventKitchenEnabled,
  listEventRequirementCompletions,
  listProfilesWithPriorAttendance,
  listRequiredEventRequirements,
  loadEventCapabilityContext,
  loadEventComparisonYear,
  resolveMemberEventRequirements,
} from "./event-requirement-status";

export type { MemberEventRequirement } from "./event-requirement-status";

export async function getMemberEventReadiness(input: { orgId: string; eventId: string; profileId: string }) {
  const [participation, capability] = await Promise.all([
    dbAdmin.query.eventParticipations.findFirst({
      where: and(
        eq(eventParticipations.orgId, input.orgId),
        eq(eventParticipations.eventId, input.eventId),
        eq(eventParticipations.profileId, input.profileId),
      ),
      columns: {
        id: true,
        status: true,
        attendanceResponse: true,
        arrivalDate: true,
        departureDate: true,
        dietaryRestrictions: true,
      },
    }),
    loadEventCapabilityContext(input.orgId, input.eventId),
  ]);

  if (!participation) return null;

  const startDate = capability.event?.startDate ?? null;
  const comparisonYear = await loadEventComparisonYear(input.orgId, input.eventId, startDate);

  const [campDetails, requirements, completions, shelterRows, priorAttendees] = await Promise.all([
    dbAdmin.query.campParticipationDetails.findFirst({
      where: and(
        eq(campParticipationDetails.orgId, input.orgId),
        eq(campParticipationDetails.eventId, input.eventId),
        eq(campParticipationDetails.participationId, participation.id),
      ),
      columns: {
        transportMode: true,
        shelterWizardDone: true,
        isBuildCrew: true,
        isStrikeCrew: true,
        arrivalTime: true,
        buildArrivalDate: true,
        burnerBusArrivalDate: true,
        burnerBusArrivalTime: true,
        burnerAirArrivalDate: true,
        burnerAirArrivalTime: true,
        privatePlaneArrivalDate: true,
        privatePlaneArrivalTime: true,
        departureTime: true,
        departureTransportMode: true,
        burnerBusDepartureDate: true,
        burnerBusDepartureTime: true,
        burnerAirDepartureDate: true,
        burnerAirDepartureTime: true,
        privatePlaneDepartureDate: true,
        privatePlaneDepartureTime: true,
        containerService: true,
        containerItemCount: true,
        containerShippingNotes: true,
        wantsBikeRental: true,
        bikeTypePreference: true,
        cookOrCleanPreference: true,
      },
    }),
    listRequiredEventRequirements(input.orgId, input.eventId),
    listEventRequirementCompletions(input.orgId, input.eventId, input.profileId),
    dbAdmin
      .select({ id: shelterAssignments.id })
      .from(shelterAssignments)
      .innerJoin(
        shelters,
        and(
          eq(shelters.orgId, shelterAssignments.orgId),
          eq(shelters.eventId, shelterAssignments.eventId),
          eq(shelters.id, shelterAssignments.shelterId),
        ),
      )
      .where(
        and(
          eq(shelterAssignments.orgId, input.orgId),
          eq(shelterAssignments.eventId, input.eventId),
          eq(shelterAssignments.userId, input.profileId),
          eq(shelterAssignments.status, "confirmed"),
        ),
      ),
    listProfilesWithPriorAttendance({ orgId: input.orgId, startDate, comparisonYear, profileId: input.profileId }),
  ]);

  return {
    participation,
    campDetails: campDetails ?? null,
    campLogisticsEnabled: isEventCampLogisticsEnabled(capability),
    kitchenEnabled: isEventKitchenEnabled(capability),
    requirements: resolveMemberEventRequirements(requirements, completions, priorAttendees.has(input.profileId)),
    hasConfirmedShelter: shelterRows.length > 0,
  };
}

export async function updateMemberCampParticipationDetails(input: {
  orgId: string;
  eventId: string;
  profileId: string;
  details: Partial<
    Pick<
      typeof campParticipationDetails.$inferInsert,
      | "transportMode"
      | "shelterWizardDone"
      | "isBuildCrew"
      | "isStrikeCrew"
      | "arrivalTime"
      | "buildArrivalDate"
      | "burnerBusArrivalDate"
      | "burnerBusArrivalTime"
      | "burnerAirArrivalDate"
      | "burnerAirArrivalTime"
      | "privatePlaneArrivalDate"
      | "privatePlaneArrivalTime"
      | "departureTime"
      | "departureTransportMode"
      | "burnerBusDepartureDate"
      | "burnerBusDepartureTime"
      | "burnerAirDepartureDate"
      | "burnerAirDepartureTime"
      | "privatePlaneDepartureDate"
      | "privatePlaneDepartureTime"
      | "containerService"
      | "containerItemCount"
      | "containerShippingNotes"
      | "wantsBikeRental"
      | "bikeTypePreference"
      | "cookOrCleanPreference"
    >
  >;
}) {
  const { orgId, eventId, details } = input;
  // ADR-132: an archived event is read-only, so the write runs with the event held FOR SHARE to
  // commit and refuses an archived one (`EventReadOnlyError`). Lock order
  // (context/knowledge/patterns/event-row-lock-order.md): the org, then the event, then the
  // participation. The upsert takes the org and the participation through its foreign keys.
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    await assertEventWritable(tx, orgId, eventId);
    const participation = await tx.query.eventParticipations.findFirst({
      where: and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, input.profileId),
      ),
      columns: { id: true },
    });
    if (!participation) throw new NotFoundError("Event participation");

    await tx
      .insert(campParticipationDetails)
      .values({ orgId, eventId, participationId: participation.id, ...details })
      .onConflictDoUpdate({
        target: [
          campParticipationDetails.orgId,
          campParticipationDetails.eventId,
          campParticipationDetails.participationId,
        ],
        set: { ...details, updatedAt: new Date().toISOString() },
      });
  });
}

export async function updateMemberEventAttendanceWindow(input: {
  orgId: string;
  eventId: string;
  profileId: string;
  arrivalDate?: string | null;
  departureDate?: string | null;
}) {
  const updates = {
    ...(input.arrivalDate !== undefined ? { arrivalDate: input.arrivalDate } : {}),
    ...(input.departureDate !== undefined ? { departureDate: input.departureDate } : {}),
  };
  if (Object.keys(updates).length === 0) return;

  await dbAdmin
    .update(eventParticipations)
    .set({ ...updates, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(eventParticipations.orgId, input.orgId),
        eq(eventParticipations.eventId, input.eventId),
        eq(eventParticipations.profileId, input.profileId),
      ),
    );
}

/**
 * Record a member's attendance answer. The participation row is locked FOR NO KEY UPDATE, then the
 * answer is written and `releaseEventShiftSeats` runs in the same transaction, so answering "not
 * attending" also gives up the member's future shifts on the event (playa-0i3qp.5). Lock order:
 * see `lockShiftForSignup`.
 */
export async function setMemberEventAttendance(input: {
  orgId: string;
  eventId: string;
  profileId: string;
  attendanceResponse: "attending" | "not_attending" | "undecided";
}) {
  const { orgId, eventId, profileId } = input;
  await dbAdmin.transaction(async (tx) => {
    const where = and(
      eq(eventParticipations.orgId, orgId),
      eq(eventParticipations.eventId, eventId),
      eq(eventParticipations.profileId, profileId),
    );
    const [locked] = await tx
      .select({ id: eventParticipations.id })
      .from(eventParticipations)
      .where(where)
      .for("no key update");
    if (!locked) throw new NotFoundError("Event participation");
    await tx
      .update(eventParticipations)
      .set({ attendanceResponse: input.attendanceResponse, updatedAt: new Date().toISOString() })
      .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, locked.id)));
    await releaseEventShiftSeats(tx, { orgId, eventId, profileId });
  });
}

export async function completeMemberEventRequirement(input: {
  orgId: string;
  eventId: string;
  profileId: string;
  requirementId: string;
  requirementVersion: number;
}) {
  const requirement = await dbAdmin.query.eventRequirements.findFirst({
    where: and(
      eq(eventRequirements.orgId, input.orgId),
      eq(eventRequirements.eventId, input.eventId),
      eq(eventRequirements.id, input.requirementId),
    ),
    columns: { id: true, required: true, completionMode: true, templateVersion: true },
  });
  if (!requirement?.required) throw new NotFoundError("Event requirement");
  if (requirement.completionMode !== "self_attest")
    throw new ForbiddenError("This requirement needs organizer confirmation");
  if (requirement.templateVersion !== input.requirementVersion)
    throw new ConflictError("This requirement changed. Refresh the page and try again.");

  await upsertEventRequirementCompletion(dbAdmin, input);
}

/**
 * Record (or refresh) one member's self-attested completion of an event requirement: who completed
 * it, when, and which template version they saw. Callers check the requirement and the member first.
 */
export async function upsertEventRequirementCompletion(
  executor: Tx | typeof dbAdmin,
  input: { orgId: string; eventId: string; profileId: string; requirementId: string; requirementVersion: number },
) {
  await executor
    .insert(eventRequirementCompletions)
    .values({
      orgId: input.orgId,
      eventId: input.eventId,
      requirementId: input.requirementId,
      profileId: input.profileId,
      completedByProfileId: input.profileId,
      requirementVersion: input.requirementVersion,
    })
    .onConflictDoUpdate({
      target: [
        eventRequirementCompletions.orgId,
        eventRequirementCompletions.eventId,
        eventRequirementCompletions.requirementId,
        eventRequirementCompletions.profileId,
      ],
      set: {
        completedByProfileId: input.profileId,
        requirementVersion: input.requirementVersion,
        completedAt: new Date().toISOString(),
      },
    });
}
