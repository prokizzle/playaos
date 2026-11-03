import { isEventFeatureEnabled } from "@playa-os/casl/features";
import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  eventRequirementCompletions,
  eventRequirements,
  events,
  legacyCampYearDetails,
  organizations,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, inArray, isNotNull, lt, or } from "drizzle-orm";

import { eventEndedBefore } from "./prior-attendance";

export interface MemberEventRequirement {
  id: string;
  title: string;
  description: string | null;
  completionMode: "self_attest" | "admin_confirm";
  templateVersion: number;
  completed: boolean;
}

export async function getMemberEventReadiness(input: { orgId: string; eventId: string; profileId: string }) {
  const [participation, org, event] = await Promise.all([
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
    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, input.orgId),
      columns: { preset: true, features: true },
    }),
    dbAdmin.query.events.findFirst({
      where: and(eq(events.orgId, input.orgId), eq(events.id, input.eventId)),
      columns: { preset: true, featureOverrides: true, startDate: true },
    }),
  ]);

  if (!participation) return null;

  const legacySourceYear = await dbAdmin.query.legacyCampYearDetails.findFirst({
    where: and(eq(legacyCampYearDetails.orgId, input.orgId), eq(legacyCampYearDetails.eventId, input.eventId)),
    columns: { sourceYear: true },
  });
  const comparisonYear =
    legacySourceYear?.sourceYear ?? (event?.startDate ? Number(event.startDate.slice(0, 4)) : null);

  const [campDetails, requirements, completions, shelterRows, priorAttendance] = await Promise.all([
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
    dbAdmin
      .select({
        id: eventRequirements.id,
        title: eventRequirements.title,
        description: eventRequirements.description,
        firstTimerOnly: eventRequirements.firstTimerOnly,
        completionMode: eventRequirements.completionMode,
        templateVersion: eventRequirements.templateVersion,
      })
      .from(eventRequirements)
      .where(
        and(
          eq(eventRequirements.orgId, input.orgId),
          eq(eventRequirements.eventId, input.eventId),
          eq(eventRequirements.required, true),
        ),
      )
      .orderBy(asc(eventRequirements.sortOrder), asc(eventRequirements.id)),
    dbAdmin
      .select({
        requirementId: eventRequirementCompletions.requirementId,
        requirementVersion: eventRequirementCompletions.requirementVersion,
      })
      .from(eventRequirementCompletions)
      .where(
        and(
          eq(eventRequirementCompletions.orgId, input.orgId),
          eq(eventRequirementCompletions.eventId, input.eventId),
          eq(eventRequirementCompletions.profileId, input.profileId),
        ),
      ),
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
    event?.startDate || comparisonYear !== null
      ? dbAdmin
          .select({ id: eventParticipations.id })
          .from(eventParticipations)
          .innerJoin(
            events,
            and(eq(events.orgId, eventParticipations.orgId), eq(events.id, eventParticipations.eventId)),
          )
          .leftJoin(
            legacyCampYearDetails,
            and(eq(legacyCampYearDetails.orgId, events.orgId), eq(legacyCampYearDetails.eventId, events.id)),
          )
          .where(
            and(
              eq(eventParticipations.orgId, input.orgId),
              eq(eventParticipations.profileId, input.profileId),
              inArray(eventParticipations.status, ["confirmed", "legacy_unknown"]),
              eq(eventParticipations.attendanceResponse, "attending"),
              or(
                event?.startDate ? eventEndedBefore(event.startDate) : undefined,
                comparisonYear !== null
                  ? and(
                      isNotNull(legacyCampYearDetails.sourceYear),
                      lt(legacyCampYearDetails.sourceYear, comparisonYear),
                    )
                  : undefined,
              ),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  const completionVersions = new Map(
    completions.map((completion) => [completion.requirementId, completion.requirementVersion]),
  );
  const eventRequirementsStatus: MemberEventRequirement[] = requirements
    .filter((requirement) => !requirement.firstTimerOnly || priorAttendance.length === 0)
    .map((requirement) => ({
      ...requirement,
      completionMode: requirement.completionMode as MemberEventRequirement["completionMode"],
      completed: completionVersions.get(requirement.id) === requirement.templateVersion,
    }));

  return {
    participation,
    campDetails: campDetails ?? null,
    campLogisticsEnabled:
      !!org &&
      !!event &&
      isEventFeatureEnabled({
        orgFeatures: org.features as Record<string, unknown> | null,
        orgPreset: org.preset,
        eventPreset: event.preset,
        eventOverrides: event.featureOverrides,
        feature: "ShelterManagement",
      }),
    requirements: eventRequirementsStatus,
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
  const participation = await dbAdmin.query.eventParticipations.findFirst({
    where: and(
      eq(eventParticipations.orgId, input.orgId),
      eq(eventParticipations.eventId, input.eventId),
      eq(eventParticipations.profileId, input.profileId),
    ),
    columns: { id: true },
  });
  if (!participation) throw new NotFoundError("Event participation");

  const { orgId, eventId, details } = input;
  await dbAdmin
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

export async function setMemberEventAttendance(input: {
  orgId: string;
  eventId: string;
  profileId: string;
  attendanceResponse: "attending" | "not_attending" | "undecided";
}) {
  const updated = await dbAdmin
    .update(eventParticipations)
    .set({ attendanceResponse: input.attendanceResponse, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(eventParticipations.orgId, input.orgId),
        eq(eventParticipations.eventId, input.eventId),
        eq(eventParticipations.profileId, input.profileId),
      ),
    )
    .returning({ id: eventParticipations.id });
  if (updated.length === 0) throw new NotFoundError("Event participation");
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

  await dbAdmin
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
