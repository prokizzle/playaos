"use server";

import { dbAdmin } from "@playa-os/db/client";
import { feeAssignments, memberCampYears, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import {
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  type ShelterType,
} from "@playa-os/portal-data/contracts/shelters";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { calculateMemberFees, updateMemberFees } from "@playa-os/portal-data/services/fee-calculator";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, withErrorHandling } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, sql } from "drizzle-orm";

import type { InviteCandidate } from "@/components/shelters/invite-candidate-match";

export async function createShelter(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const shelterType = formData.get("shelter_type") as string;
      const name = formData.get("name") as string;
      const maxOccupants = parseInt(formData.get("max_occupants") as string, 10) || 1;
      const rvLengthFt = formData.get("rv_length_ft") ? parseInt(formData.get("rv_length_ft") as string, 10) : null;
      const rvAmperage = formData.get("rv_amperage") ? parseInt(formData.get("rv_amperage") as string, 10) : null;
      const shelterLengthFt = formData.get("shelter_length_ft")
        ? parseFloat(formData.get("shelter_length_ft") as string)
        : null;
      const shelterWidthFt = formData.get("shelter_width_ft")
        ? parseFloat(formData.get("shelter_width_ft") as string)
        : null;
      const shelterHeightFt = formData.get("shelter_height_ft")
        ? parseFloat(formData.get("shelter_height_ft") as string)
        : null;
      const needsPower = formData.get("needs_power") === "true";
      const needsPumping = formData.get("needs_pumping") === "true";
      const shelterDescription = formData.get("shelter_description") as string | null;

      // Validate shelter data via DBC contract
      assertValidShelterData({
        shelter_type: shelterType as ShelterType,
        name,
        max_occupants: maxOccupants,
        rv_length_ft: rvLengthFt,
        rv_amperage: rvAmperage,
        shelter_length_ft: shelterLengthFt,
        shelter_width_ft: shelterWidthFt,
        shelter_height_ft: shelterHeightFt,
        needs_power: needsPower,
        needs_pumping: needsPumping,
        shelter_description: shelterDescription,
      });

      const year = new Date().getFullYear();

      // Check if user already owns a shelter this year
      const existingShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.year, year), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      // Create shelter
      const [shelter] = await dbAdmin
        .insert(shelters)
        .values({
          ownerUserId: userId,
          name,
          shelterType,
          rvLengthFt,
          rvAmperage,
          shelterLengthFt: shelterLengthFt != null ? String(shelterLengthFt) : null,
          shelterWidthFt: shelterWidthFt != null ? String(shelterWidthFt) : null,
          shelterHeightFt: shelterHeightFt != null ? String(shelterHeightFt) : null,
          needsPower,
          needsPumping,
          shelterDescription: shelterDescription || null,
          maxOccupants,
          year,
          orgId,
        })
        .returning();

      if (!shelter) throw new NotFoundError("Shelter");

      // Create owner assignment
      await dbAdmin.insert(shelterAssignments).values({
        shelterId: shelter.id,
        userId,
        isOwner: true,
        status: "confirmed",
        orgId,
      });

      // Recalculate fees if RV/trailer - RV fees are add-ons (not base dues)
      if (isRvType(shelterType as ShelterType) && rvAmperage) {
        const fees = await calculateMemberFees(userId, shelterType, rvAmperage, null, undefined, { orgId });
        await updateMemberFees(userId, fees.feeTierId, fees.discountCodeId, "addon", { orgId });
      }

      // Notify admins opted into logistics notifications
      const profile = await dbAdmin.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { name: true },
      });
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: userId,
        changeType: "Shelter",
        changeDetails: [`Registered a new ${shelterType} shelter: "${name}"`],
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_CREATED, { shelterId: shelter.id, shelterType });
      return { shelterId: shelter.id };
    },
    { action: "createShelter" },
  );
}

export async function joinShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Check shelter capacity
      const shelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { id: true, maxOccupants: true },
      });

      if (!shelter) throw new ConflictError("Shelter not found");

      // Count current occupants
      const [countResult] = await dbAdmin
        .select({ count: sql<number>`count(*)::int` })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));

      const currentOccupants = countResult?.count || 0;
      const maxOccupants = shelter.maxOccupants ?? 1;
      if (currentOccupants >= maxOccupants) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if already assigned
      const existing = await dbAdmin.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existing) {
        throw new ConflictError("Already assigned to this shelter");
      }

      await dbAdmin.insert(shelterAssignments).values({
        shelterId,
        userId,
        isOwner: false,
        status: "pending",
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_JOINED, { shelterId });
      return undefined;
    },
    { action: "joinShelter" },
  );
}

export async function leaveShelter(assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Check assignment belongs to user and isn't owner
      const assignment = await dbAdmin.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, isOwner: true },
      });

      if (!assignment) throw new ConflictError("Assignment not found");
      if (assignment.isOwner) throw new ConflictError("Owners cannot leave their shelter");

      await dbAdmin
        .delete(shelterAssignments)
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_LEFT, { assignmentId });
      return undefined;
    },
    { action: "leaveShelter" },
  );
}

/**
 * Bounded candidate set for the shelter invite combobox (PLA-1054): members attending
 * the org's active camp year, minus the shelter owner and anyone already assigned or
 * invited to this shelter. Fetched once and searched locally client-side — replaces the
 * prior free-text search that surfaced every active/pending member org-wide, including
 * non-attending members, by full name.
 */
export async function getShelterInviteCandidates(shelterId: string): Promise<InviteCandidate[]> {
  const { orgId, userId } = await requireOrgContext();

  // Only the shelter owner can see this — matches inviteToShelter's own ownership check.
  // Without it, any member could enumerate attending members (including emails) for a
  // shelter they don't own by calling this server action directly with its id.
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
    columns: { id: true, ownerUserId: true },
  });
  if (!shelter || shelter.ownerUserId !== userId) return [];

  const year = await getActiveCampYear(orgId);

  const excludedRows = await dbAdmin
    .select({ userId: shelterAssignments.userId })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));
  const excluded = new Set(excludedRows.map((r) => r.userId));

  const attendingRows = await dbAdmin
    .select({ userId: memberCampYears.userId })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
    );
  const candidateIds = attendingRows.map((r) => r.userId).filter((id) => !excluded.has(id));
  if (candidateIds.length === 0) return [];

  return dbAdmin
    .select({ id: profiles.id, firstName: profiles.firstName, lastName: profiles.lastName, email: profiles.email })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, candidateIds)));
}

export async function inviteToShelter(shelterId: string, inviteeUserId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Verify caller owns this shelter
      const shelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { id: true, ownerUserId: true, maxOccupants: true },
      });

      if (!shelter) throw new ConflictError("Shelter not found");
      if (shelter.ownerUserId !== userId) throw new ConflictError("Only the shelter owner can send invitations");

      // Check capacity
      const [countResult] = await dbAdmin
        .select({ count: sql<number>`count(*)::int` })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));

      const currentOccupants = countResult?.count || 0;
      if (currentOccupants >= (shelter.maxOccupants ?? 1)) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if invitee is already assigned or invited
      const existing = await dbAdmin.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, inviteeUserId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, status: true },
      });

      if (existing) {
        throw new ConflictError(existing.status === "invited" ? "Already invited" : "Already assigned to this shelter");
      }

      await dbAdmin.insert(shelterAssignments).values({
        shelterId,
        userId: inviteeUserId,
        isOwner: false,
        status: "invited",
        invitedBy: userId,
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_INVITE_SENT, { shelterId, inviteeUserId });
      return undefined;
    },
    { action: "inviteToShelter" },
  );
}

export async function respondToInvite(assignmentId: string, accept: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Verify assignment belongs to user and is an invitation
      const assignment = await dbAdmin.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, status: true, userId: true },
      });

      if (!assignment) throw new ConflictError("Invitation not found");
      if (assignment.status !== "invited") {
        throw new ConflictError("This is not a pending invitation");
      }

      if (accept) {
        await dbAdmin
          .update(shelterAssignments)
          .set({ status: "confirmed" })
          .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));
      } else {
        // Decline = delete the assignment
        await dbAdmin
          .delete(shelterAssignments)
          .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));
      }

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_INVITE_RESPONDED, { assignmentId, accepted: accept });
      return undefined;
    },
    { action: "respondToInvite" },
  );
}

export async function updateShelter(
  shelterId: string,
  data: {
    name?: string | null;
    max_occupants?: number;
    rv_length_ft?: number | null;
    rv_amperage?: number | null;
    shelter_length_ft?: number | null;
    shelter_width_ft?: number | null;
    shelter_height_ft?: number | null;
    needs_power?: boolean;
    needs_pumping?: boolean;
    shelter_description?: string | null;
  },
) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Verify user owns this shelter
      const shelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { id: true, ownerUserId: true, shelterType: true },
      });

      if (!shelter) throw new ConflictError("Shelter not found");
      if (shelter.ownerUserId !== userId) throw new ConflictError("You can only edit your own shelter");

      // Validate update data via DBC contract
      assertValidShelterUpdate(shelter.shelterType as ShelterType, data);

      // Build update object
      const updates: Record<string, unknown> = {
        name: data.name || null,
        maxOccupants: data.max_occupants || 1,
      };

      // Only update RV fields if it's an RV/trailer
      if (isRvType(shelter.shelterType as ShelterType)) {
        updates.rvLengthFt = data.rv_length_ft;
        updates.rvAmperage = data.rv_amperage;

        // Recalculate fees if amperage changed - RV fees are add-ons
        if (data.rv_amperage) {
          const fees = await calculateMemberFees(userId, "rv", data.rv_amperage, null, undefined, { orgId });
          await updateMemberFees(userId, fees.feeTierId, fees.discountCodeId, "addon", { orgId });
        }
      }

      // Update dimension fields for dimensioned shelter types
      if (isDimensionedType(shelter.shelterType as ShelterType)) {
        updates.shelterLengthFt = data.shelter_length_ft != null ? String(data.shelter_length_ft) : null;
        updates.shelterWidthFt = data.shelter_width_ft != null ? String(data.shelter_width_ft) : null;
        updates.shelterHeightFt = data.shelter_height_ft != null ? String(data.shelter_height_ft) : null;
      }

      // Update vehicle-specific fields
      if (["car", "truck", "van"].includes(shelter.shelterType)) {
        updates.needsPower = data.needs_power ?? false;
        updates.needsPumping = data.needs_pumping ?? false;
      }

      // "other" type needs description
      if (shelter.shelterType === "other") {
        updates.shelterDescription = data.shelter_description ?? null;
      }

      await dbAdmin
        .update(shelters)
        .set(updates)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      // Notify admins opted into logistics notifications
      const profile = await dbAdmin.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { name: true },
      });
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: userId,
        changeType: "Shelter",
        changeDetails: [`Updated their ${shelter.shelterType} shelter`],
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_UPDATED, { shelterId });
      return undefined;
    },
    { action: "updateShelter" },
  );
}

export async function deleteShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Verify user owns this shelter
      const shelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { id: true, ownerUserId: true, shelterType: true, rvAmperage: true, name: true },
      });

      if (!shelter) throw new NotFoundError("Shelter");
      if (shelter.ownerUserId !== userId) throw new ConflictError("You can only delete your own shelter");

      // Clean up RV/trailer addon fee assignment
      if (isRvType(shelter.shelterType as ShelterType)) {
        await dbAdmin
          .delete(feeAssignments)
          .where(
            and(
              eq(feeAssignments.userId, userId),
              eq(feeAssignments.feeType, "addon"),
              eq(feeAssignments.year, new Date().getFullYear()),
              eq(feeAssignments.orgId, orgId),
            ),
          );
      }

      // Delete shelter (assignments cascade)
      await dbAdmin.delete(shelters).where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      // Notify admins
      const profile = await dbAdmin.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { name: true },
      });
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: userId,
        changeType: "Shelter",
        changeDetails: [`Deleted their ${shelter.shelterType} shelter "${shelter.name || "Unnamed"}"`],
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_DELETED, { shelterId, shelterType: shelter.shelterType });
      return undefined;
    },
    { action: "deleteShelter" },
  );
}
