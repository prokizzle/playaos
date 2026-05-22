"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import {
  assertValidAssignmentTransition,
  assertValidMapCoordinates,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  type ShelterAssignmentStatus,
  type ShelterType,
} from "@/lib/contracts/shelters";
import { db } from "@/lib/drizzle";
import { feeAssignments, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";

export async function approveShelterAssignment(assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const assignment = await db.query.shelterAssignments.findFirst({
        where: and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)),
        columns: { status: true },
      });
      if (!assignment) throw new NotFoundError("Shelter assignment");

      assertValidAssignmentTransition(assignment.status as ShelterAssignmentStatus, "confirmed");

      await db
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

      invalidate.adminShelters();
    },
    { action: "approveShelterAssignment" },
  );
}

export async function removeShelterAssignment(assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Fetch assignment before deleting so we can sync the user's contact
      const assignment = await db.query.shelterAssignments.findFirst({
        where: and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)),
        columns: { userId: true },
      });

      await db
        .delete(shelterAssignments)
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

      if (assignment?.userId) {
        try {
          identifyFromDb(assignment.userId);
        } catch {
          // fire-and-forget
        }
        track(assignment.userId, EVENTS.SHELTER_ASSIGNMENT_REMOVED, { assignmentId });
      }

      invalidate.adminShelters();
    },
    { action: "removeShelterAssignment" },
  );
}

export async function adminAssignToShelter(shelterId: string, userId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Check if already assigned
      const existing = await db.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existing) throw new ConflictError("Member is already assigned to this shelter");

      await db.insert(shelterAssignments).values({
        shelterId,
        userId,
        isOwner: false,
        status: "confirmed",
        orgId,
      });

      invalidate.adminShelters();
      try {
        identifyFromDb(userId);
      } catch {
        // fire-and-forget
      }
      track(userId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId });
    },
    { action: "adminAssignToShelter" },
  );
}

export async function updateShelterPlacement(shelterId: string, mapX: number, mapY: number) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      try {
        assertValidMapCoordinates(mapX, mapY);
      } catch (e) {
        throw new ValidationError(e instanceof Error ? e.message : "Invalid map coordinates");
      }

      await db
        .update(shelters)
        .set({ mapX, mapY })
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      invalidate.adminShelters();
    },
    { action: "updateShelterPlacement" },
  );
}

export async function clearShelterPlacement(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(shelters)
        .set({ mapX: null, mapY: null })
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      invalidate.adminShelters();
    },
    { action: "clearShelterPlacement" },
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
      const { orgId } = await requireAdminContext();

      // Get shelter type to apply conditional field logic
      const shelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { shelterType: true },
      });

      if (!shelter) throw new NotFoundError("Shelter");

      // Validate update data via DBC contract
      try {
        assertValidShelterUpdate(shelter.shelterType as ShelterType, data);
      } catch (e) {
        throw new ValidationError(e instanceof Error ? e.message : "Validation failed");
      }

      const updates: Partial<typeof shelters.$inferInsert> = {
        name: data.name || null,
        maxOccupants: data.max_occupants || 1,
      };

      if (isRvType(shelter.shelterType as ShelterType)) {
        updates.rvLengthFt = data.rv_length_ft;
        updates.rvAmperage = data.rv_amperage;
      }

      if (isDimensionedType(shelter.shelterType as ShelterType)) {
        updates.shelterLengthFt = data.shelter_length_ft != null ? String(data.shelter_length_ft) : null;
        updates.shelterWidthFt = data.shelter_width_ft != null ? String(data.shelter_width_ft) : null;
        updates.shelterHeightFt = data.shelter_height_ft != null ? String(data.shelter_height_ft) : null;
      }

      if (["car", "truck", "van"].includes(shelter.shelterType)) {
        updates.needsPower = data.needs_power ?? false;
        updates.needsPumping = data.needs_pumping ?? false;
      }

      if (shelter.shelterType === "other") {
        updates.shelterDescription = data.shelter_description ?? null;
      }

      await db
        .update(shelters)
        .set(updates)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      // Sync the shelter owner's contact — their shelter_type property may have changed
      const ownerShelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { ownerUserId: true },
      });
      if (ownerShelter?.ownerUserId) {
        try {
          identifyFromDb(ownerShelter.ownerUserId);
        } catch {
          // fire-and-forget
        }
      }

      invalidate.adminShelters();
    },
    { action: "updateShelter" },
  );
}

export async function adminDeleteShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Fetch shelter to get owner and type for fee cleanup
      const shelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { id: true, ownerUserId: true, shelterType: true },
      });

      if (!shelter) throw new NotFoundError("Shelter");

      // Wrap fee cleanup + shelter delete in a tx so a failure on shelter
      // delete rolls back the fee row delete — billing state never ends up
      // partially cleaned. Year for the fee delete MUST match how
      // `assignFeeTier` inserts (`new Date().getFullYear()`); fixing both
      // call sites to use active year is a separate billing-surface migration.
      await db.transaction(async (tx) => {
        if (isRvType(shelter.shelterType as ShelterType) && shelter.ownerUserId) {
          await tx
            .delete(feeAssignments)
            .where(
              and(
                eq(feeAssignments.userId, shelter.ownerUserId),
                eq(feeAssignments.feeType, "addon"),
                eq(feeAssignments.year, new Date().getFullYear()),
                eq(feeAssignments.orgId, orgId),
              ),
            );
        }

        // Delete shelter (assignments cascade)
        await tx.delete(shelters).where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
      });

      invalidate.adminShelters();
    },
    { action: "adminDeleteShelter" },
  );
}
