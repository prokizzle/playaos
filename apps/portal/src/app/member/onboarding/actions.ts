"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  feeAssignments,
  feeTiers,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { assertValidAttendanceResponse } from "@playa-os/portal-data/contracts";
import type { AttendanceResponse } from "@playa-os/portal-data/contracts/attendance";
import {
  CUSTOM_FIELD_TRANSPORT_VALUES,
  type CustomFieldsData,
  isCustomFieldVisible,
  validateCustomFieldAnswers,
} from "@playa-os/portal-data/contracts/custom-fields";
import {
  assertRvFieldsIfRequired,
  assertShelterDescriptionIfOther,
  assertValidMaxOccupants,
  assertValidShelterName,
  assertValidShelterType,
  isRvType,
  type ShelterType,
} from "@playa-os/portal-data/contracts/shelters";
import {
  completeMemberEventRequirement,
  getMemberEventReadiness,
  setMemberEventAttendance,
  updateMemberCampParticipationDetails,
} from "@playa-os/portal-data/members/event-readiness";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { selectFeeTierName } from "@playa-os/portal-data/services/fee-calculator-utils";
import { getProfileQuestionnaireDefinitions } from "@playa-os/portal-data/settings/questionnaire";
import { lockShelterProfiles } from "@playa-os/portal-data/shelters/profile-lock";
import {
  requestShelterJoin as requestShelterJoinData,
  ShelterSocialError,
} from "@playa-os/portal-data/shelters/social";
import { logWizardDoneFailure } from "@playa-os/portal-data/shelters/wizard-done";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, withErrorHandling } from "@playa-os/portal-infra/errors";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { isAdminRole } from "@playa-os/shared";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { resolveRenderedEvent } from "../../../lib/request-event-context";
import { createServerSupabaseClient } from "../../../lib/supabase-server";

type TransportMode = Exclude<(typeof CUSTOM_FIELD_TRANSPORT_VALUES)[number], "unsure">;

export interface RequiredProfileFields {
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  /** Omitted when the event does not ask for it; the stored value is left unchanged. */
  dietary_restrictions?: string[];
  /** Omitted when the event does not ask for it; the stored value is left unchanged. */
  tshirt_size?: string;
  transport_mode?: string;
}

export async function updateRequiredFields(renderedEventId: string | null, data: RequiredProfileFields) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      const transportMode = data.transport_mode && data.transport_mode !== "unsure" ? data.transport_mode : null;
      if (
        transportMode &&
        !CUSTOM_FIELD_TRANSPORT_VALUES.includes(transportMode as (typeof CUSTOM_FIELD_TRANSPORT_VALUES)[number])
      ) {
        throw new ValidationError("Select a valid transport option");
      }

      // Profile fields and year-scoped fields are written in parallel
      await Promise.all([
        dbAdmin
          .update(profiles)
          .set({
            firstName: data.first_name,
            lastName: data.last_name,
            phone: data.phone,
            emergencyContactName: data.emergency_contact_name,
            emergencyContactPhone: data.emergency_contact_phone,
            dietaryRestrictions: data.dietary_restrictions,
            tshirtSize: data.tshirt_size,
          })
          .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId))),
        selectedEvent &&
        data.transport_mode !== undefined &&
        (await getMemberEventReadiness({ orgId, eventId: selectedEvent.id, profileId: userId }))?.campLogisticsEnabled
          ? updateMemberCampParticipationDetails({
              orgId,
              eventId: selectedEvent.id,
              profileId: userId,
              details: { transportMode: transportMode as TransportMode | null },
            })
          : Promise.resolve(),
      ]);

      invalidate.memberProfile();
    },
    { action: "updateRequiredFields" },
  );
}

export async function updateQuestionnaire(renderedEventId: string | null, answers: Record<string, unknown>) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      const allDefinitions = await getProfileQuestionnaireDefinitions(orgId);
      const eventReadiness = selectedEvent
        ? await getMemberEventReadiness({ orgId, eventId: selectedEvent.id, profileId: userId })
        : null;
      // Mirrors the member layout: transport is only collectable for a selected logistics event.
      const definitions =
        !selectedEvent || !eventReadiness?.campLogisticsEnabled
          ? allDefinitions.filter((definition) => definition.target !== "campYear.transportMode")
          : allDefinitions;
      const result = validateCustomFieldAnswers(definitions, answers);
      if (result.errors.length > 0) throw new ValidationError(result.errors.join(" "));

      const profile = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        columns: { customFields: true },
      });
      if (!profile) throw new NotFoundError("Profile");

      const existing =
        profile.customFields && typeof profile.customFields === "object" && !Array.isArray(profile.customFields)
          ? profile.customFields
          : {};
      const profilePatch: {
        firstName?: string;
        lastName?: string;
        phone?: string | null;
        emergencyContactName?: string | null;
        emergencyContactPhone?: string | null;
        dietaryRestrictions?: string[] | null;
        tshirtSize?: string | null;
      } = {};
      let transportMode: TransportMode | null | undefined;

      for (const definition of definitions) {
        const value = result.values[definition.key];
        if (value === undefined || !isCustomFieldVisible(definition, answers as CustomFieldsData)) continue;
        switch (definition.target) {
          case "profile.firstName":
            if (value === null) {
              break;
            }
            if (typeof value !== "string")
              throw new ValidationError(`${definition.label} must be text to map to first name.`);
            profilePatch.firstName = value;
            break;
          case "profile.lastName":
            if (value === null) {
              break;
            }
            if (typeof value !== "string")
              throw new ValidationError(`${definition.label} must be text to map to last name.`);
            profilePatch.lastName = value;
            break;
          case "profile.phone":
            if (value === null) {
              profilePatch.phone = null;
              break;
            }
            if (typeof value !== "string")
              throw new ValidationError(`${definition.label} must be text to map to phone.`);
            profilePatch.phone = value;
            break;
          case "profile.emergencyContactName":
            if (value === null) {
              profilePatch.emergencyContactName = null;
              break;
            }
            if (typeof value !== "string")
              throw new ValidationError(`${definition.label} must be text to map to emergency name.`);
            profilePatch.emergencyContactName = value;
            break;
          case "profile.emergencyContactPhone":
            if (value === null) {
              profilePatch.emergencyContactPhone = null;
              break;
            }
            if (typeof value !== "string")
              throw new ValidationError(`${definition.label} must be text to map to emergency phone.`);
            profilePatch.emergencyContactPhone = value;
            break;
          case "profile.dietaryRestrictions":
            if (value === null) {
              profilePatch.dietaryRestrictions = null;
              break;
            }
            if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
              throw new ValidationError(`${definition.label} must be a list to map to dietary restrictions.`);
            }
            profilePatch.dietaryRestrictions = value;
            break;
          case "profile.tshirtSize":
            if (value === null) {
              profilePatch.tshirtSize = null;
              break;
            }
            if (typeof value !== "string")
              throw new ValidationError(`${definition.label} must be text to map to t-shirt size.`);
            profilePatch.tshirtSize = value.toUpperCase();
            break;
          case "campYear.transportMode":
            if (value === null) {
              transportMode = null;
              break;
            }
            if (value === "unsure") {
              // The event's transport column has no "unsure" value. Keep the concrete mode the profile
              // gate collected; nulling it would send the member back through that gate.
              break;
            }
            if (
              typeof value !== "string" ||
              !CUSTOM_FIELD_TRANSPORT_VALUES.includes(value as (typeof CUSTOM_FIELD_TRANSPORT_VALUES)[number])
            )
              throw new ValidationError(`${definition.label} must be text to map to transport.`);
            transportMode = value as TransportMode;
            break;
          default:
            break;
        }
      }

      const visibleValues = Object.fromEntries(
        definitions
          .filter(
            (definition) =>
              definition.target !== "campYear.transportMode" &&
              isCustomFieldVisible(definition, answers as CustomFieldsData),
          )
          .map((definition) => [definition.key, result.values[definition.key]]),
      );
      await dbAdmin.transaction(async (tx) => {
        if (Object.keys(profilePatch).length > 0 || Object.keys(result.values).length > 0) {
          await tx
            .update(profiles)
            .set({ ...profilePatch, customFields: { ...existing, ...visibleValues } })
            .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
        }
      });
      if (transportMode !== undefined && selectedEvent && eventReadiness?.campLogisticsEnabled) {
        await updateMemberCampParticipationDetails({
          orgId,
          eventId: selectedEvent.id,
          profileId: userId,
          details: { transportMode },
        });
      }

      invalidate.memberProfile();
    },
    { action: "updateQuestionnaire" },
  );
}

export async function setAttendanceResponse(renderedEventId: string | null, response: AttendanceResponse) {
  return withErrorHandling(
    async () => {
      assertValidAttendanceResponse(response);
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      await setMemberEventAttendance({
        orgId,
        eventId: selectedEvent.id,
        profileId: userId,
        attendanceResponse: response,
      });

      invalidate.memberProfile();
    },
    { action: "setAttendanceResponse" },
  );
}

export async function completeEventRequirement(
  renderedEventId: string | null,
  requirementId: string,
  requirementVersion: number,
) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      await completeMemberEventRequirement({
        orgId,
        eventId: selectedEvent.id,
        profileId: userId,
        requirementId,
        requirementVersion,
      });
      invalidate.memberProfile();
    },
    { action: "completeEventRequirement" },
  );
}

export async function setPasswordAndMarkDone(password: string) {
  return withErrorHandling(
    async () => {
      if (!password || password.length < 8) {
        throw new ValidationError("Password must be at least 8 characters.");
      }

      const { orgId, userId } = await requireOrgContext();

      const supabase = await createServerSupabaseClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(error.message);

      await dbAdmin
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
    },
    { action: "setPasswordAndMarkDone" },
  );
}

export async function skipPasswordGate() {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      await dbAdmin
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
    },
    { action: "skipPasswordGate" },
  );
}

export type TentShelterType = Exclude<ShelterType, "rv" | "trailer">;

export interface TentShelterData {
  shelterType: TentShelterType;
  name: string;
  maxOccupants: number;
  shelterDescription?: string | null;
}

export async function createShelterAndMarkWizardDone(renderedEventId: string | null, data: TentShelterData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_confirmed_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");

      assertValidShelterType(data.shelterType);
      if (isRvType(data.shelterType as ShelterType)) {
        throw new ValidationError("Use the RV path for RV/trailer shelters");
      }
      assertValidShelterName(data.name || null);
      assertValidMaxOccupants(data.maxOccupants);
      assertShelterDescriptionIfOther(data.shelterType as ShelterType, data.shelterDescription ?? null);

      const existingShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.eventId, selectedEvent.id), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this event");
      }

      await dbAdmin.transaction(async (tx) => {
        // Lock order (event-row-lock-order.md): the org, then the owner's profile, then the event FOR
        // SHARE, before any insert. ADR-132: an archived event refuses the create before it writes.
        await lockOrgKeyShare(tx, orgId);
        await lockShelterProfiles(tx, orgId, [userId]);
        await assertEventWritable(tx, orgId, selectedEvent.id);
        const [shelter] = await tx
          .insert(shelters)
          .values({
            ownerUserId: userId,
            eventId: selectedEvent.id,
            name: data.name || null,
            shelterType: data.shelterType,
            maxOccupants: data.maxOccupants,
            year: null,
            orgId,
            shelterDescription: data.shelterDescription || null,
          })
          .returning();

        if (!shelter) throw new NotFoundError("Shelter");

        await tx.insert(shelterAssignments).values({
          shelterId: shelter.id,
          eventId: selectedEvent.id,
          userId,
          isOwner: true,
          status: "confirmed",
          orgId,
        });
      });

      // The shelter is committed; marking the wizard done is best-effort, as in the other shelter
      // creators. An archive committed after the create refuses the flag, and the create still succeeds.
      await updateMemberCampParticipationDetails({
        orgId,
        eventId: selectedEvent.id,
        profileId: userId,
        details: { shelterWizardDone: true },
      }).catch(logWizardDoneFailure("createShelterAndMarkWizardDone.wizardDone", { orgId, eventId: selectedEvent.id }));

      invalidate.memberProfile();
      invalidate.memberShelter();
    },
    { action: "createShelterAndMarkWizardDone" },
  );
}

export interface RvShelterData {
  shelterType: "rv" | "trailer";
  name: string;
  rvLengthFt: number | null;
  rvAmperage: number;
  maxOccupants: number;
  rvDuesPayerUserId: string | null;
  mateUserIds: string[];
}

export async function createRvShelterAndMarkWizardDone(renderedEventId: string | null, data: RvShelterData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_confirmed_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");

      assertValidShelterType(data.shelterType);
      if (!isRvType(data.shelterType)) {
        throw new ValidationError("Use the tent path for non-RV shelters");
      }
      assertValidShelterName(data.name || null);
      assertValidMaxOccupants(data.maxOccupants);
      assertRvFieldsIfRequired(data.shelterType, data.rvLengthFt, data.rvAmperage);

      // Enforce capacity: owner + unique additional members must fit
      const additionalUserIds = new Set<string>(data.mateUserIds);
      if (data.rvDuesPayerUserId && data.rvDuesPayerUserId !== userId) {
        additionalUserIds.add(data.rvDuesPayerUserId);
      }
      const totalOccupants = 1 + additionalUserIds.size;
      if (totalOccupants > data.maxOccupants) {
        throw new ValidationError(`Too many occupants (${totalOccupants}) for max capacity of ${data.maxOccupants}`);
      }
      if ((data.mateUserIds?.length ?? 0) > 0 || (data.rvDuesPayerUserId && data.rvDuesPayerUserId !== userId)) {
        throw new ValidationError("Create your RV shelter first; members can join after they accept an invitation.");
      }
      if (additionalUserIds.size > 0) {
        const participants = await dbAdmin
          .select({ profileId: eventParticipations.profileId })
          .from(eventParticipations)
          .where(
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, selectedEvent.id),
              inArray(eventParticipations.profileId, [...additionalUserIds]),
              eq(eventParticipations.status, "confirmed"),
              eq(eventParticipations.attendanceResponse, "attending"),
            ),
          );
        if (participants.length !== additionalUserIds.size) {
          throw new ValidationError("Every shelter member and fee payer must be registered for this event");
        }
      }
      const feePayerId = data.rvDuesPayerUserId ?? userId;
      const feeTier = await dbAdmin.query.feeTiers.findFirst({
        where: and(
          eq(feeTiers.orgId, orgId),
          eq(feeTiers.eventId, selectedEvent.id),
          eq(feeTiers.name, selectFeeTierName(data.shelterType, data.rvAmperage)),
          eq(feeTiers.isActive, true),
        ),
        columns: { id: true },
      });
      if (!feeTier) throw new ValidationError("This event has not configured an RV fee tier");

      const existingFeeAssignment = await dbAdmin.query.feeAssignments.findFirst({
        where: and(
          eq(feeAssignments.orgId, orgId),
          eq(feeAssignments.eventId, selectedEvent.id),
          eq(feeAssignments.userId, feePayerId),
          eq(feeAssignments.feeType, "addon"),
        ),
        columns: { feeTierId: true },
      });
      if (existingFeeAssignment && existingFeeAssignment.feeTierId !== feeTier.id) {
        throw new ConflictError("An RV add-on fee is already assigned for this event");
      }

      const existingShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.eventId, selectedEvent.id), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this event");
      }

      await dbAdmin.transaction(async (tx) => {
        // Lock order (event-row-lock-order.md): the org, then every profile the inserts reference
        // (owner, mates, fee payer; lockShelterProfiles dedupes and sorts), then the event FOR SHARE,
        // before any insert. ADR-132: an archived event refuses the create before it writes.
        await lockOrgKeyShare(tx, orgId);
        await lockShelterProfiles(tx, orgId, [userId, ...additionalUserIds, feePayerId]);
        await assertEventWritable(tx, orgId, selectedEvent.id);
        const [shelter] = await tx
          .insert(shelters)
          .values({
            ownerUserId: userId,
            eventId: selectedEvent.id,
            name: data.name || null,
            shelterType: data.shelterType,
            rvLengthFt: data.rvLengthFt,
            rvAmperage: data.rvAmperage,
            maxOccupants: data.maxOccupants,
            year: null,
            orgId,
            rvDuesPayerUserId: data.rvDuesPayerUserId,
          })
          .returning();

        if (!shelter) throw new NotFoundError("Shelter");

        // Owner assignment
        await tx.insert(shelterAssignments).values({
          shelterId: shelter.id,
          eventId: selectedEvent.id,
          userId,
          isOwner: true,
          status: "confirmed",
          orgId,
        });

        // Insert confirmed assignments for dues payer (if different) + mates
        for (const mateId of additionalUserIds) {
          await tx.insert(shelterAssignments).values({
            shelterId: shelter.id,
            eventId: selectedEvent.id,
            userId: mateId,
            isOwner: false,
            status: "confirmed",
            orgId,
          });
        }
        if (!existingFeeAssignment) {
          await tx
            .insert(feeAssignments)
            .values({ orgId, eventId: selectedEvent.id, userId: feePayerId, feeTierId: feeTier.id, feeType: "addon" })
            .onConflictDoNothing({
              target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
              where: isNotNull(feeAssignments.eventId),
            });
        }
      });

      // The shelter is committed; marking the wizard done is best-effort, as in the other shelter
      // creators. An archive committed after the create refuses the flag, and the create still succeeds.
      await updateMemberCampParticipationDetails({
        orgId,
        eventId: selectedEvent.id,
        profileId: userId,
        details: { shelterWizardDone: true },
      }).catch(
        logWizardDoneFailure("createRvShelterAndMarkWizardDone.wizardDone", { orgId, eventId: selectedEvent.id }),
      );

      invalidate.memberProfile();
      invalidate.memberShelter();
    },
    { action: "createRvShelterAndMarkWizardDone" },
  );
}

export async function markShelterWizardDone(renderedEventId: string | null) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      await updateMemberCampParticipationDetails({
        orgId,
        eventId: selectedEvent.id,
        profileId: userId,
        details: { shelterWizardDone: true },
      });

      invalidate.memberProfile();
    },
    { action: "markShelterWizardDone" },
  );
}

/** Maps portal-data's domain errors onto the portal's ActionError classes so withErrorHandling surfaces them. */
function toActionError(error: unknown): unknown {
  if (!(error instanceof ShelterSocialError)) return error;
  switch (error.code) {
    case "not_found":
      return new NotFoundError(error.message.replace(/ not found$/, ""));
    case "validation":
      return new ValidationError(error.message);
    case "conflict":
      return new ConflictError(error.message);
    case "forbidden":
      return new ForbiddenError(error.message);
  }
}

/**
 * Creates a pending shelter assignment for the requester and emails the owner
 * a magic-link confirmation. Marks shelter_wizard_done so the gate closes
 * while the owner reviews the request. Thin adapter over portal-data, which
 * signs the join token the /confirm/shelter/[token] page verifies.
 */
export async function requestShelterJoin(renderedEventId: string | null, shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      try {
        await requestShelterJoinData({
          orgId,
          userId,
          shelterId,
          eventId: selectedEvent.id,
          hideDrafts: !isAdminRole(role),
        });
      } catch (error) {
        throw toActionError(error);
      }
      invalidate.memberProfile();
    },
    { action: "requestShelterJoin" },
  );
}
