"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { assertValidAttendanceResponse } from "@playa-os/portal-data/contracts";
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
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { calculateMemberFees, updateMemberFees } from "@playa-os/portal-data/services/fee-calculator";
import { getProfileQuestionnaireDefinitions } from "@playa-os/portal-data/settings/questionnaire";
import {
  requestShelterJoin as requestShelterJoinData,
  ShelterSocialError,
} from "@playa-os/portal-data/shelters/social";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, withErrorHandling } from "@playa-os/portal-infra/errors";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { createServerSupabaseClient } from "../../../lib/supabase-server";

type TransportMode = Exclude<(typeof CUSTOM_FIELD_TRANSPORT_VALUES)[number], "unsure">;

export interface RequiredProfileFields {
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  dietary_restrictions: string[];
  tshirt_size: string;
  transport_mode: string;
}

export async function updateRequiredFields(data: RequiredProfileFields) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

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
        upsertCampYear(userId, currentYear, orgId, {
          transportMode: data.transport_mode === "unsure" ? null : data.transport_mode || null,
        }),
      ]);

      invalidate.memberProfile();
    },
    { action: "updateRequiredFields" },
  );
}

export async function updateQuestionnaire(answers: Record<string, unknown>) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const definitions = await getProfileQuestionnaireDefinitions(orgId);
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
              transportMode = null;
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

      const activeYear = await getActiveCampYear(orgId);
      const visibleValues = Object.fromEntries(
        definitions
          .filter((definition) => isCustomFieldVisible(definition, answers as CustomFieldsData))
          .map((definition) => [definition.key, result.values[definition.key]]),
      );
      await dbAdmin.transaction(async (tx) => {
        if (Object.keys(profilePatch).length > 0 || Object.keys(result.values).length > 0) {
          await tx
            .update(profiles)
            .set({ ...profilePatch, customFields: { ...existing, ...visibleValues } })
            .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
        }
        if (transportMode !== undefined) {
          await tx
            .insert(memberCampYears)
            .values({
              userId,
              year: activeYear,
              orgId,
              transportMode,
              updatedAt: new Date().toISOString(),
            })
            .onConflictDoUpdate({
              target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
              set: { transportMode, updatedAt: new Date().toISOString() },
            });
        }
      });

      invalidate.memberProfile();
    },
    { action: "updateQuestionnaire" },
  );
}

export async function setAttendanceResponse(response: AttendanceResponse) {
  return withErrorHandling(
    async () => {
      assertValidAttendanceResponse(response);
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      await upsertCampYear(userId, currentYear, orgId, { attendanceResponse: response });

      invalidate.memberProfile();
    },
    { action: "setAttendanceResponse" },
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

export async function createShelterAndMarkWizardDone(data: TentShelterData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      assertValidShelterType(data.shelterType);
      if (isRvType(data.shelterType as ShelterType)) {
        throw new ValidationError("Use the RV path for RV/trailer shelters");
      }
      assertValidShelterName(data.name || null);
      assertValidMaxOccupants(data.maxOccupants);
      assertShelterDescriptionIfOther(data.shelterType as ShelterType, data.shelterDescription ?? null);

      const existingShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      await dbAdmin.transaction(async (tx) => {
        const [shelter] = await tx
          .insert(shelters)
          .values({
            ownerUserId: userId,
            name: data.name || null,
            shelterType: data.shelterType,
            maxOccupants: data.maxOccupants,
            year: currentYear,
            orgId,
            shelterDescription: data.shelterDescription || null,
          })
          .returning();

        if (!shelter) throw new NotFoundError("Shelter");

        await tx.insert(shelterAssignments).values({
          shelterId: shelter.id,
          userId,
          isOwner: true,
          status: "confirmed",
          orgId,
        });
      });

      await upsertCampYear(userId, currentYear, orgId, { shelterWizardDone: true });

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

export async function createRvShelterAndMarkWizardDone(data: RvShelterData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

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

      const existingShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      await dbAdmin.transaction(async (tx) => {
        const [shelter] = await tx
          .insert(shelters)
          .values({
            ownerUserId: userId,
            name: data.name || null,
            shelterType: data.shelterType,
            rvLengthFt: data.rvLengthFt,
            rvAmperage: data.rvAmperage,
            maxOccupants: data.maxOccupants,
            year: currentYear,
            orgId,
            rvDuesPayerUserId: data.rvDuesPayerUserId,
          })
          .returning();

        if (!shelter) throw new NotFoundError("Shelter");

        // Owner assignment
        await tx.insert(shelterAssignments).values({
          shelterId: shelter.id,
          userId,
          isOwner: true,
          status: "confirmed",
          orgId,
        });

        // Insert confirmed assignments for dues payer (if different) + mates
        for (const mateId of additionalUserIds) {
          await tx.insert(shelterAssignments).values({
            shelterId: shelter.id,
            userId: mateId,
            isOwner: false,
            status: "confirmed",
            orgId,
          });
        }
      });

      // Calculate and assign RV placement fees to the payer
      const feePayerId = data.rvDuesPayerUserId ?? userId;
      const fees = await calculateMemberFees(feePayerId, data.shelterType, data.rvAmperage, null, undefined, { orgId });
      await updateMemberFees(feePayerId, fees.feeTierId, fees.discountCodeId, "addon", { orgId });

      await upsertCampYear(userId, currentYear, orgId, { shelterWizardDone: true });

      invalidate.memberProfile();
      invalidate.memberShelter();
    },
    { action: "createRvShelterAndMarkWizardDone" },
  );
}

export async function markShelterWizardDone() {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      await upsertCampYear(userId, currentYear, orgId, { shelterWizardDone: true });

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
export async function requestShelterJoin(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      try {
        await requestShelterJoinData({ orgId, userId, shelterId });
      } catch (error) {
        throw toActionError(error);
      }
      invalidate.memberProfile();
    },
    { action: "requestShelterJoin" },
  );
}
