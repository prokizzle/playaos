"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { db } from "@playa-os/db/client";
import { profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { assertValidAttendanceResponse } from "@playa-os/portal-data/contracts";
import {
  assertRvFieldsIfRequired,
  assertShelterDescriptionIfOther,
  assertValidMaxOccupants,
  assertValidShelterName,
  assertValidShelterType,
  isRvType,
  type ShelterType,
} from "@playa-os/portal-data/contracts/shelters";
import { sendEmail } from "@playa-os/portal-data/email/client";
import { ShelterJoinRequestEmail } from "@playa-os/portal-data/email/templates/shelter-join-request";
import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { calculateMemberFees, updateMemberFees } from "@playa-os/portal-data/services/fee-calculator";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, withErrorHandling } from "@playa-os/portal-infra/errors";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { requireAuth } from "@playa-os/portal-infra/errors/helpers";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { getAppUrl } from "@/lib/app-url";
import { signShelterInviteToken } from "@/lib/tokens/shelter-invite";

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
      const fees = await calculateMemberFees(feePayerId, data.shelterType, data.rvAmperage, null, undefined, { orgId });
      await updateMemberFees(feePayerId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon", { orgId });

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

/**
 * Creates a pending shelter assignment for the requester and emails the owner
 * a magic-link confirmation. Marks shelter_wizard_done so the gate closes
 * while the owner reviews the request.
 */
export async function requestShelterJoin(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      // Fetch shelter + owner info in one query
      const shelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { id: true, name: true, ownerUserId: true, maxOccupants: true },
      });

      if (!shelter) throw new NotFoundError("Shelter");
      if (shelter.ownerUserId === userId) {
        throw new ValidationError("You cannot request to join your own shelter");
      }

      // Check for duplicate pending/confirmed assignment
      const existing = await db.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, status: true },
      });

      if (existing) {
        if (existing.status === "confirmed") throw new ConflictError("You are already assigned to this shelter");
        if (existing.status === "pending")
          throw new ConflictError("You already have a pending request for this shelter");
      }

      // Check capacity (count confirmed assignments)
      const confirmedAssignments = await db.query.shelterAssignments.findMany({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
        ),
        columns: { id: true },
      });
      const maxOccupants = shelter.maxOccupants ?? 1;
      if (confirmedAssignments.length >= maxOccupants) {
        throw new ValidationError("This shelter is at capacity");
      }

      // Fetch owner + requester profiles for email (requester name is in the profile, not on auth context)
      const [owner, requesterProfile] = await Promise.all([
        db.query.profiles.findFirst({
          where: and(eq(profiles.id, shelter.ownerUserId), eq(profiles.orgId, orgId)),
          columns: { email: true, firstName: true },
        }),
        db.query.profiles.findFirst({
          where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
          columns: { name: true },
        }),
      ]);

      if (!owner?.email) throw new NotFoundError("Shelter owner");

      const requesterName = requesterProfile?.name ?? "A camp member";

      // Build magic-link tokens for confirm + decline (embed orgId so confirm page can scope queries)
      const token = signShelterInviteToken(shelterId, userId, orgId);
      const baseUrl = getAppUrl();
      const confirmUrl = `${baseUrl}/confirm/shelter/${token}?action=confirm`;
      const declineUrl = `${baseUrl}/confirm/shelter/${token}?action=decline`;

      // Send email BEFORE writing to DB — if this fails, nothing is committed and the
      // user can simply try again without getting stuck in a broken state.
      const emailResult = await sendEmail({
        to: owner.email,
        subject: `${requesterName} wants to join your shelter`,
        react: ShelterJoinRequestEmail({
          ownerFirstName: owner.firstName ?? owner.email,
          requesterName,
          shelterName: shelter.name ?? "",
          confirmUrl,
          declineUrl,
        }),
        emailType: "shelter_join_request",
        orgId,
      });

      if (!emailResult.success) {
        logError(emailResult.error, { action: "requestShelterJoin/sendEmail", extra: { shelterId, orgId } });
        throw new Error("Failed to send confirmation email to shelter owner. Please try again.");
      }

      // Email confirmed — now commit the DB state
      await db.insert(shelterAssignments).values({
        shelterId,
        userId,
        isOwner: false,
        status: "pending",
        orgId,
      });

      // Mark wizard done — pending request is enough to close the gate
      await upsertCampYear(userId, currentYear, orgId, { shelterWizardDone: true });

      invalidate.memberProfile();
    },
    { action: "requestShelterJoin" },
  );
}
