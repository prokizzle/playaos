"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidShelterUpdate, isDimensionedType, isRvType, type ShelterType } from "@/lib/contracts/shelters";
import { db } from "@/lib/drizzle";
import { feeAssignments, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";
import { NotFoundError } from "@/lib/errors";

export async function approveShelterAssignment(assignmentId: string) {
  const { orgId } = await requireOrgContext();

  await db
    .update(shelterAssignments)
    .set({ status: "confirmed" })
    .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

  invalidate.adminShelters();
  return { success: true };
}

export async function removeShelterAssignment(assignmentId: string) {
  const { orgId } = await requireOrgContext();

  // Fetch assignment before deleting so we can sync the user's contact
  const assignment = await db.query.shelterAssignments.findFirst({
    where: and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)),
    columns: { userId: true },
  });

  await db
    .delete(shelterAssignments)
    .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

  if (assignment?.userId) {
    identifyFromDb(assignment.userId);
    track(assignment.userId, EVENTS.SHELTER_ASSIGNMENT_REMOVED, { assignmentId });
  }

  invalidate.adminShelters();
  return { success: true };
}

export async function adminAssignToShelter(shelterId: string, userId: string) {
  const { orgId } = await requireOrgContext();

  // Check if already assigned
  const existing = await db.query.shelterAssignments.findFirst({
    where: and(
      eq(shelterAssignments.shelterId, shelterId),
      eq(shelterAssignments.userId, userId),
      eq(shelterAssignments.orgId, orgId),
    ),
    columns: { id: true },
  });

  if (existing) return { error: "Member is already assigned to this shelter" };

  await db.insert(shelterAssignments).values({
    shelterId,
    userId,
    isOwner: false,
    status: "confirmed",
    orgId,
  });

  invalidate.adminShelters();
  identifyFromDb(userId);
  track(userId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId });
  return { success: true };
}

export async function updateShelterPlacement(shelterId: string, mapX: number, mapY: number) {
  const { orgId } = await requireOrgContext();

  await db
    .update(shelters)
    .set({ mapX, mapY })
    .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

  invalidate.adminShelters();
  return { success: true };
}

export async function clearShelterPlacement(shelterId: string) {
  const { orgId } = await requireOrgContext();

  await db
    .update(shelters)
    .set({ mapX: null, mapY: null })
    .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

  invalidate.adminShelters();
  return { success: true };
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
  const { orgId } = await requireOrgContext();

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
    return { error: e instanceof Error ? e.message : "Validation failed" };
  }

  const updates: Record<string, unknown> = {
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
    identifyFromDb(ownerShelter.ownerUserId);
  }

  invalidate.adminShelters();
  return { success: true };
}

export async function adminDeleteShelter(shelterId: string) {
  const { orgId } = await requireOrgContext();

  // Fetch shelter to get owner and type for fee cleanup
  const shelter = await db.query.shelters.findFirst({
    where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
    columns: { id: true, ownerUserId: true, shelterType: true },
  });

  if (!shelter) throw new NotFoundError("Shelter");

  // Clean up RV/trailer addon fee assignment for the owner
  if (isRvType(shelter.shelterType as ShelterType) && shelter.ownerUserId) {
    await db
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
  await db.delete(shelters).where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

  invalidate.adminShelters();
  return { success: true };
}
