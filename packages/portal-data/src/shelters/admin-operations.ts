import { dbAdmin } from "@playa-os/db/client";
import { feeAssignments, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  assertValidAssignmentTransition,
  assertValidMapCoordinates,
  isRvType,
  type ShelterAssignmentStatus,
  type ShelterType,
  shouldMigrateRvAddonFeeOnOwnershipTransfer,
} from "../contracts/shelters";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { hasEventShelterEligibility } from "./event-eligibility";
import {
  addonFeeWhere,
  assignShelterAddon,
  createOwnedShelter,
  deleteOwnedShelter,
  type OwnerShelterCreate,
  OwnerShelterError,
  type OwnerShelterPatch,
  updateOwnedShelter,
} from "./owner";
import { lockShelterProfiles } from "./profile-lock";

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
function shelterInScope(eventId: string | undefined) {
  return eventId ? eq(shelters.eventId, eventId) : isNull(shelters.eventId);
}
/** On the annual path a requested year must be the shelter's own (ADR-132). */
function outsideAnnualYear(shelter: { year: number | null }, scope: { eventId?: string; year?: number }) {
  return !scope.eventId && scope.year !== undefined && shelter.year !== scope.year;
}
async function scopedShelter(orgId: string, id: string, scope: { eventId?: string; year?: number }) {
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(shelterInScope(scope.eventId), eq(shelters.orgId, orgId), eq(shelters.id, id)),
  });
  if (!shelter || outsideAnnualYear(shelter, scope)) throw new OwnerShelterError("not_found", "Shelter not found");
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
/**
 * Called only after the API authenticates an administrator; every referenced row stays tenant
 * scoped. With `scope.eventId` (resolved by the caller, ADR-132) only that event's shelters and
 * assignments are reachable, new placements carry the event, and a member placed in or handed an
 * event shelter must be a confirmed, attending participant of the published event. Without it,
 * only annual shelters.
 */
export async function applyAdminShelterOperation(
  orgId: string,
  input: AdminShelterOperation,
  scope: { eventId?: string; year?: number } = {},
): Promise<AdminShelterOperationResult> {
  const { eventId } = scope;
  if (input.action === "create") {
    const result = await createOwnedShelter(
      { orgId, userId: input.ownerUserId },
      { ...input.data, year: scope.year, eventId, completeWizard: false, hasSpaceForOthers: false },
    );
    return { success: true, shelterId: result.shelterId };
  }
  if (input.action === "update" || input.action === "delete") {
    const shelter = await scopedShelter(orgId, input.shelterId, scope);
    if (!shelter.ownerUserId) invalid("Shelter has no owner");
    // Admin operation: drafts are visible (ADR-128).
    const actor = { orgId, userId: shelter.ownerUserId, hideDrafts: false };
    if (input.action === "delete") await deleteOwnedShelter(actor, shelter.id, eventId);
    else {
      const result = await updateOwnedShelter(actor, shelter.id, input.data, eventId);
      return { success: true, feesRecalculated: result.feesRecalculated };
    }
    return { success: true };
  }
  return dbAdmin.transaction(async (tx) => {
    const userId = "userId" in input ? input.userId : "newOwnerUserId" in input ? input.newOwnerUserId : null;
    // Lock order (event-row-lock-order.md): the org, then the member an insert will reference, then
    // the shelters, then the event. The assignment and fee inserts take the org and the member
    // FOR KEY SHARE through their foreign keys; taking them late, after the event, could deadlock
    // with a registration (profile, then event) or an admin member edit (org, then profile).
    await lockOrgKeyShare(tx, orgId);
    if (userId) {
      // NO KEY UPDATE, so a concurrent fee INSERT that references this member is not deadlocked.
      // One id, filtered to the org: an empty result means the member is not in the tenant.
      const locked = await lockShelterProfiles(tx, orgId, [userId]);
      if (locked.size === 0) throw new OwnerShelterError("not_found", "Member not found");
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
      .where(and(shelterInScope(eventId), eq(shelters.orgId, orgId)))
      .orderBy(shelters.id)
      .for("update");
    const shelter = locked.find((row) => row.id === shelterId);
    if (!shelter || outsideAnnualYear(shelter, scope)) throw new OwnerShelterError("not_found", "Shelter not found");
    // ADR-132: an archived event's shelters are read-only, for admins too. The event is held FOR SHARE
    // until commit, after the shelters and before the eligibility query (which locks participations).
    await assertEventWritable(tx, orgId, shelter.eventId);
    if (!eventId && shelter.year === null) invalid("Legacy shelter is missing its year");
    // Shelters that share this one's scope: the event's, or the annual shelters of its year.
    const peers = eventId ? locked : locked.filter((row) => row.year === shelter.year);
    if (eventId && userId && !(await hasEventShelterEligibility(tx, { orgId, eventId, profileId: userId })))
      throw new OwnerShelterError("validation", "Member must be a confirmed, attending participant of this event");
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
        // These carry no userId, so the assignment's member is checked here: an occupied status in an
        // event shelter needs confirmed, attending participation; a decline never does.
        if (
          eventId &&
          occupiedStatuses.includes(status) &&
          !(await hasEventShelterEligibility(tx, { orgId, eventId, profileId: assignment.userId }))
        )
          invalid("Member must be a confirmed, attending participant of this event");
        if (!occupiedStatuses.includes(assignment.status ?? "") && occupiedStatuses.includes(status))
          await capacity(tx, orgId, shelterId, shelter.maxOccupants);
        await tx
          .update(shelterAssignments)
          .set({ status })
          .where(and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.id, assignment.id)));
      }
    } else if (input.action === "assign" || input.action === "move") {
      const yearIds = peers.map((row) => row.id);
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
        await tx.insert(shelterAssignments).values({
          orgId,
          shelterId,
          eventId: eventId ?? null,
          userId: input.userId,
          status: "confirmed",
          isOwner: false,
        });
    } else if (input.action === "transfer") {
      const owned = peers.find((row) => row.id !== shelterId && row.ownerUserId === input.newOwnerUserId);
      if (owned)
        throw new OwnerShelterError(
          "conflict",
          eventId ? "Member already owns a shelter for this event" : "Member already owns a shelter for this year",
        );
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
        await tx.insert(shelterAssignments).values({
          orgId,
          shelterId,
          eventId: eventId ?? null,
          userId: input.newOwnerUserId,
          isOwner: true,
          status: "confirmed",
        });
      // An RV with no amperage has no add-on tier to move to the new owner, so the old owner's fee and
      // the payer stay as they are rather than being deleted with no replacement.
      const migrate =
        shelter.ownerUserId &&
        shelter.rvAmperage != null &&
        shouldMigrateRvAddonFeeOnOwnershipTransfer(shelter.ownerUserId, shelter.rvDuesPayerUserId);
      if (migrate && shelter.ownerUserId !== input.newOwnerUserId && isRvType(shelter.shelterType as ShelterType)) {
        const scope = { year: shelter.year, eventId: shelter.eventId };
        await tx.delete(feeAssignments).where(addonFeeWhere(orgId, shelter.ownerUserId as string, scope));
        await assignShelterAddon(
          tx,
          { orgId, userId: input.newOwnerUserId },
          shelter.shelterType as ShelterType,
          shelter.rvAmperage as number,
          scope,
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
