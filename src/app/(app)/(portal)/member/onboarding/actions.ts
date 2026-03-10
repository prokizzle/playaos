"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidAttendanceResponse } from "@/lib/contracts";
import {
  assertRvFieldsIfRequired,
  assertShelterDescriptionIfOther,
  assertValidMaxOccupants,
  assertValidShelterName,
  assertValidShelterType,
  isRvType,
  type ShelterType,
} from "@/lib/contracts/shelters";
import { db } from "@/lib/drizzle";
import { profiles, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError, withErrorHandling } from "@/lib/errors";
import { ValidationError } from "@/lib/errors/errors";
import { requireAuth } from "@/lib/errors/helpers";
import type { AttendanceResponse } from "@/lib/queries/camp-years";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { calculateMemberFees, updateMemberFees } from "@/lib/services/fee-calculator";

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
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      // Profile fields and year-scoped fields are written in parallel
      await Promise.all([
        db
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
          .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId))),
        upsertCampYear(user.id, currentYear, orgId, {
          transportMode: data.transport_mode === "unsure" ? null : data.transport_mode || null,
        }),
      ]);

      invalidate.memberProfile();
    },
    { action: "updateRequiredFields" },
  );
}

export async function setAttendanceResponse(response: AttendanceResponse) {
  return withErrorHandling(
    async () => {
      assertValidAttendanceResponse(response);
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      await upsertCampYear(user.id, currentYear, orgId, { attendanceResponse: response });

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

      const user = await requireAuth();
      const { orgId, clerkUserId } = await requireOrgContext();

      const clerk = await clerkClient();
      await clerk.users.updateUser(clerkUserId, { password });

      await db
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
    },
    { action: "setPasswordAndMarkDone" },
  );
}

export async function skipPasswordGate() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();

      await db
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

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

      const existingShelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      await db.transaction(async (tx) => {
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

      const existingShelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.year, currentYear), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      await db.transaction(async (tx) => {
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
      const fees = await calculateMemberFees(feePayerId, data.shelterType, data.rvAmperage, null);
      await updateMemberFees(feePayerId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");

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
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      await upsertCampYear(user.id, currentYear, orgId, { shelterWizardDone: true });

      invalidate.memberProfile();
    },
    { action: "markShelterWizardDone" },
  );
}
