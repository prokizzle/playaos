import { dbAdmin } from "@playa-os/db/client";
import { feeAssignments, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  assertValidAssignmentTransition,
  assertValidMapCoordinates,
  isRvType,
  type ShelterAssignmentStatus,
  type ShelterType,
  shouldMigrateRvAddonFeeOnOwnershipTransfer,
} from "../contracts/shelters";
import {
  assignShelterAddon,
  createOwnedShelter,
  deleteOwnedShelter,
  type OwnerShelterCreate,
  OwnerShelterError,
  type OwnerShelterPatch,
  updateOwnedShelter,
} from "./owner";

export type AdminShelterOperation =
  | { action: "approve"; assignmentId: string }
  | { action: "remove"; assignmentId: string }
  | { action: "status"; assignmentId: string; status: ShelterAssignmentStatus }
  | { action: "assign" | "move"; shelterId: string; userId: string; forceOverCapacity?: boolean }
  | { action: "transfer"; shelterId: string; newOwnerUserId: string }
  | { action: "create"; ownerUserId: string; data: OwnerShelterCreate }
  | { action: "update"; shelterId: string; data: OwnerShelterPatch }
  | { action: "placement"; shelterId: string; mapX: number | null; mapY: number | null }
  | { action: "delete"; shelterId: string };
export interface AdminShelterOperationResult {
  success: true;
  shelterId?: string;
  feesRecalculated?: boolean;
}
type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];
const occupiedStatuses = ["pending", "confirmed", "invited"];
function invalid(message: string): never {
  throw new OwnerShelterError("validation", message);
}
async function scopedShelter(orgId: string, id: string) {
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(isNull(shelters.eventId), eq(shelters.orgId, orgId), eq(shelters.id, id)),
  });
  if (!shelter) throw new OwnerShelterError("not_found", "Shelter not found");
  return shelter;
}
async function capacity(tx: Tx, orgId: string, shelterId: string, maximum: number | null, force = false) {
  if (force) return;
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(shelterAssignments)
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.shelterId, shelterId),
        inArray(shelterAssignments.status, occupiedStatuses),
      ),
    );
  if ((row?.count ?? 0) >= (maximum ?? 1)) throw new OwnerShelterError("conflict", "Shelter is at capacity");
}
/** Called only after the API authenticates an administrator; every referenced row stays tenant scoped. */
export async function applyAdminShelterOperation(
  orgId: string,
  input: AdminShelterOperation,
): Promise<AdminShelterOperationResult> {
  if (input.action === "create") {
    const result = await createOwnedShelter(
      { orgId, userId: input.ownerUserId },
      { ...input.data, completeWizard: false, hasSpaceForOthers: false },
    );
    return { success: true, shelterId: result.shelterId };
  }
  if (input.action === "update" || input.action === "delete") {
    const shelter = await scopedShelter(orgId, input.shelterId);
    if (!shelter.ownerUserId) invalid("Shelter has no owner");
    const actor = { orgId, userId: shelter.ownerUserId };
    if (input.action === "delete") await deleteOwnedShelter(actor, shelter.id);
    else {
      const result = await updateOwnedShelter(actor, shelter.id, input.data);
      return { success: true, feesRecalculated: result.feesRecalculated };
    }
    return { success: true };
  }
  return dbAdmin.transaction(async (tx) => {
    const userId = "userId" in input ? input.userId : "newOwnerUserId" in input ? input.newOwnerUserId : null;
    if (userId) {
      const [member] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.id, userId)))
        .for("update")
        .limit(1);
      if (!member) throw new OwnerShelterError("not_found", "Member not found");
    }
    const assignmentId = "assignmentId" in input ? input.assignmentId : null;
    const initial = assignmentId
      ? await tx.query.shelterAssignments.findFirst({
          where: and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.id, assignmentId)),
        })
      : null;
    if (assignmentId && !initial) throw new OwnerShelterError("not_found", "Assignment not found");
    const shelterId = "shelterId" in input ? input.shelterId : initial?.shelterId;
    if (!shelterId) throw new OwnerShelterError("not_found", "Shelter not found");
    // All admin moves lock the tenant's shelters in a stable order, preventing reciprocal move races.
    const locked = await tx
      .select()
      .from(shelters)
      .where(and(isNull(shelters.eventId), eq(shelters.orgId, orgId)))
      .orderBy(shelters.id)
      .for("update");
    const shelter = locked.find((row) => row.id === shelterId);
    if (!shelter) throw new OwnerShelterError("not_found", "Shelter not found");
    if (shelter.year === null) invalid("Event-scoped shelters require event-specific operations");
    if (input.action === "placement") {
      if ((input.mapX === null) !== (input.mapY === null)) invalid("Both map coordinates must be supplied or cleared");
      if (input.mapX !== null && input.mapY !== null) {
        try {
          assertValidMapCoordinates(input.mapX, input.mapY);
        } catch (error) {
          invalid(error instanceof Error ? error.message : "Invalid coordinates");
        }
      }
      await tx
        .update(shelters)
        .set({ mapX: input.mapX, mapY: input.mapY })
        .where(and(eq(shelters.orgId, orgId), eq(shelters.id, shelterId)));
    } else if (input.action === "approve" || input.action === "remove" || input.action === "status") {
      const assignment = await tx.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.id, input.assignmentId),
          eq(shelterAssignments.shelterId, shelterId),
        ),
      });
      if (!assignment) throw new OwnerShelterError("not_found", "Assignment not found");
      if (input.action === "remove") {
        if (assignment.isOwner) invalid("Transfer ownership before removing the owner");
        await tx
          .delete(shelterAssignments)
          .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.id, assignment.id)));
      } else {
        const status = input.action === "approve" ? "confirmed" : input.status;
        try {
          assertValidAssignmentTransition(assignment.status as ShelterAssignmentStatus, status);
        } catch (error) {
          invalid(error instanceof Error ? error.message : "Invalid status transition");
        }
        if (assignment.isOwner && status !== "confirmed") invalid("Owner must remain confirmed");
        if (!occupiedStatuses.includes(assignment.status ?? "") && occupiedStatuses.includes(status))
          await capacity(tx, orgId, shelterId, shelter.maxOccupants);
        await tx
          .update(shelterAssignments)
          .set({ status })
          .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.id, assignment.id)));
      }
    } else if (input.action === "assign" || input.action === "move") {
      const yearIds = locked.filter((row) => row.year === shelter.year).map((row) => row.id);
      const existing = await tx
        .select()
        .from(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.orgId, orgId),
            eq(shelterAssignments.userId, input.userId),
            inArray(shelterAssignments.shelterId, yearIds),
          ),
        );
      const target = existing.find((row) => row.shelterId === shelterId);
      if (input.action === "move" && existing.some((row) => row.isOwner && row.shelterId !== shelterId))
        invalid("Transfer ownership before moving an owner");
      if (!target || !occupiedStatuses.includes(target.status ?? ""))
        await capacity(tx, orgId, shelterId, shelter.maxOccupants, input.forceOverCapacity);
      if (input.action === "move") {
        const removeIds = existing.filter((row) => row.shelterId !== shelterId).map((row) => row.id);
        if (removeIds.length)
          await tx
            .delete(shelterAssignments)
            .where(and(eq(shelterAssignments.orgId, orgId), inArray(shelterAssignments.id, removeIds)));
      }
      if (target)
        await tx
          .update(shelterAssignments)
          .set({ status: "confirmed" })
          .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.id, target.id)));
      else
        await tx
          .insert(shelterAssignments)
          .values({ orgId, shelterId, userId: input.userId, status: "confirmed", isOwner: false });
    } else if (input.action === "transfer") {
      const owned = locked.find(
        (row) => row.year === shelter.year && row.id !== shelterId && row.ownerUserId === input.newOwnerUserId,
      );
      if (owned) throw new OwnerShelterError("conflict", "Member already owns a shelter for this year");
      const target = await tx.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, input.newOwnerUserId),
        ),
      });
      if (!target || !occupiedStatuses.includes(target.status ?? ""))
        await capacity(tx, orgId, shelterId, shelter.maxOccupants);
      await tx
        .update(shelterAssignments)
        .set({ isOwner: false })
        .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.shelterId, shelterId)));
      if (target)
        await tx
          .update(shelterAssignments)
          .set({ isOwner: true, status: "confirmed" })
          .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.id, target.id)));
      else
        await tx
          .insert(shelterAssignments)
          .values({ orgId, shelterId, userId: input.newOwnerUserId, isOwner: true, status: "confirmed" });
      const migrate =
        shelter.ownerUserId &&
        shouldMigrateRvAddonFeeOnOwnershipTransfer(shelter.ownerUserId, shelter.rvDuesPayerUserId);
      if (migrate && shelter.ownerUserId !== input.newOwnerUserId && isRvType(shelter.shelterType as ShelterType)) {
        await tx
          .delete(feeAssignments)
          .where(
            and(
              eq(feeAssignments.orgId, orgId),
              eq(feeAssignments.userId, shelter.ownerUserId as string),
              eq(feeAssignments.year, shelter.year),
              eq(feeAssignments.feeType, "addon"),
            ),
          );
        if (shelter.rvAmperage)
          await assignShelterAddon(
            tx,
            { orgId, userId: input.newOwnerUserId },
            shelter.shelterType as ShelterType,
            shelter.rvAmperage,
            shelter.year,
          );
      }
      await tx
        .update(shelters)
        .set({ ownerUserId: input.newOwnerUserId, ...(migrate ? { rvDuesPayerUserId: null } : {}) })
        .where(and(eq(shelters.orgId, orgId), eq(shelters.id, shelterId)));
    }
    return { success: true as const };
  });
}
