"use server";

import { dbAdmin } from "@playa-os/db/client";
import { feeAssignments, shelterAssignments, shelters } from "@playa-os/db/schema";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import {
  assertValidAssignmentTransition,
  assertValidMapCoordinates,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  resolveRvAddonFeePayerUserId,
  type ShelterAssignmentStatus,
  type ShelterType,
  shouldMigrateRvAddonFeeOnOwnershipTransfer,
} from "@playa-os/portal-data/contracts/shelters";
import {
  applyUserFeeAssignment,
  calculateMemberFees,
  updateMemberFees,
} from "@playa-os/portal-data/services/fee-calculator";
import { hasEventShelterEligibility } from "@playa-os/portal-data/shelters/event-eligibility";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { requireOperationsScope } from "@/lib/operations-event-scope";

import {
  type AdminShelterScope,
  annualRvFeeNotMigrated,
  annualRvFeeNotUpdated,
  assertShelterInScope,
  EVENT_RV_FEE_NOT_MIGRATED,
  EVENT_RV_FEE_NOT_UPDATED,
  feeScopeWhere,
  feeWriterBillsScope,
  toShelterScope,
} from "./shelter-scope";

/**
 * Every action takes the scope token its page rendered (ADR-132, playa-0i3qp.11.2.12) and
 * re-authorizes it under the operations gate. A shelter or assignment outside that scope is
 * reported missing, so an action can never reach another event's or another year's row.
 */
async function requireShelterScope(scopeToken: unknown) {
  const { orgId, scope } = await requireOperationsScope(scopeToken);
  return { orgId, scope: toShelterScope(scope) };
}

async function loadShelterInScope(orgId: string, scope: AdminShelterScope, shelterId: string) {
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
    columns: {
      id: true,
      eventId: true,
      year: true,
      maxOccupants: true,
      ownerUserId: true,
      shelterType: true,
      rvAmperage: true,
      rvDuesPayerUserId: true,
    },
  });
  assertShelterInScope(shelter, scope);
  return shelter;
}

async function loadAssignmentInScope(orgId: string, scope: AdminShelterScope, assignmentId: string) {
  const assignment = await dbAdmin.query.shelterAssignments.findFirst({
    where: and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)),
    columns: { status: true, userId: true, shelterId: true, eventId: true },
  });
  if (!assignment) throw new NotFoundError("Shelter assignment");
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, assignment.shelterId), eq(shelters.orgId, orgId)),
    columns: { eventId: true, year: true },
  });
  assertShelterInScope(shelter, scope, "Shelter assignment");
  if ((assignment.eventId ?? null) !== (shelter.eventId ?? null)) throw new NotFoundError("Shelter assignment");
  return assignment;
}

export async function approveShelterAssignment(scopeToken: string, assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const assignment = await loadAssignmentInScope(orgId, scope, assignmentId);

      assertValidAssignmentTransition(assignment.status as ShelterAssignmentStatus, "confirmed");

      await dbAdmin
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

      invalidate.adminShelters();
    },
    { action: "approveShelterAssignment" },
  );
}

export async function removeShelterAssignment(scopeToken: string, assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const assignment = await loadAssignmentInScope(orgId, scope, assignmentId);

      await dbAdmin
        .delete(shelterAssignments)
        .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));

      if (assignment.userId) {
        try {
          identifyFromDb(assignment.userId);
        } catch {
          // identifyFromDb is fire-and-forget; swallow.
        }
        track(assignment.userId, EVENTS.SHELTER_ASSIGNMENT_REMOVED, { assignmentId }).catch(() => undefined);
      }

      invalidate.adminShelters();
    },
    { action: "removeShelterAssignment" },
  );
}

/**
 * @param force Bypass the capacity check. The caller must have already shown the admin
 * the capacity warning (see the ValidationError thrown below) and gotten explicit
 * confirmation before retrying with force: true — this function does not prompt.
 */
export async function adminAssignToShelter(scopeToken: string, shelterId: string, userId: string, force = false) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const shelter = await loadShelterInScope(orgId, scope, shelterId);

      const existing = await dbAdmin.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existing) throw new ConflictError("Member is already assigned to this shelter");

      if (!force) {
        // Matches the occupancy definition used by the member-facing join/invite routes
        // (api/member/shelter/join, api/member/shelter/invite): every assignment row
        // counts, not just confirmed ones, so admin-assign enforces the same capacity
        // members already can't exceed.
        const occupantAssignments = await dbAdmin.query.shelterAssignments.findMany({
          where: and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)),
          columns: { id: true },
        });
        const maxOccupants = shelter.maxOccupants ?? 1;
        if (occupantAssignments.length >= maxOccupants) {
          throw new ValidationError(
            `This shelter is at capacity (${occupantAssignments.length}/${maxOccupants}). Call again with force to assign anyway.`,
          );
        }
      }

      const assignment = {
        shelterId,
        userId,
        isOwner: false,
        status: "confirmed",
        orgId,
        // An event shelter's assignment carries its event (ADR-132); a null here would read as annual.
        eventId: shelter.eventId,
      };
      const { eventId } = shelter;
      if (eventId) {
        // An event place needs confirmed, attending participation in the published event, even when
        // `force` skips capacity. The check locks the participation row, so it shares the insert's tx.
        await dbAdmin.transaction(async (tx) => {
          if (!(await hasEventShelterEligibility(tx, { orgId, eventId, profileId: userId })))
            throw new ValidationError("Member must be a confirmed, attending participant of this event");
          await tx.insert(shelterAssignments).values(assignment);
        });
      } else {
        await dbAdmin.insert(shelterAssignments).values(assignment);
      }

      invalidate.adminShelters();
      try {
        identifyFromDb(userId);
      } catch {
        // fire-and-forget
      }
      track(userId, EVENTS.MEMBER_ASSIGNED_TO_SHELTER, { shelterId, force }).catch(() => undefined);
    },
    { action: "adminAssignToShelter" },
  );
}

export async function updateShelterPlacement(scopeToken: string, shelterId: string, mapX: number, mapY: number) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);

      // Validate bounds via the shared contract so client-side bypass
      // can't persist out-of-grid coordinates.
      try {
        assertValidMapCoordinates(mapX, mapY);
      } catch (e) {
        throw new ValidationError(e instanceof Error ? e.message : "Invalid map coordinates");
      }
      await loadShelterInScope(orgId, scope, shelterId);

      await dbAdmin
        .update(shelters)
        .set({ mapX, mapY })
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      invalidate.adminShelters();
    },
    { action: "updateShelterPlacement" },
  );
}

export async function clearShelterPlacement(scopeToken: string, shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      await loadShelterInScope(orgId, scope, shelterId);

      await dbAdmin
        .update(shelters)
        .set({ mapX: null, mapY: null })
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      invalidate.adminShelters();
    },
    { action: "clearShelterPlacement" },
  );
}

export async function updateShelter(
  scopeToken: string,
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
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const shelter = await loadShelterInScope(orgId, scope, shelterId);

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

      await dbAdmin
        .update(shelters)
        .set(updates)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

      const ownerShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
        columns: { ownerUserId: true, rvDuesPayerUserId: true },
      });
      if (ownerShelter?.ownerUserId) {
        try {
          identifyFromDb(ownerShelter.ownerUserId);
        } catch {
          // fire-and-forget
        }
      }

      // RV amperage drives an addon fee tier (see member/onboarding/actions.ts for the dues-payer
      // rule). The admin edit path lacked this sync entirely — an admin correcting a member's
      // amperage never updated their fee tier. Unlike the fire-and-forget analytics call above, a
      // failed sync here leaves billing silently wrong, so it's reported back to the caller.
      let feeSyncMessage: string | undefined;
      const newAmperage = data.rv_amperage;
      const amperageChanged = newAmperage != null && newAmperage !== shelter.rvAmperage;
      const feePayerUserId = resolveRvAddonFeePayerUserId(
        ownerShelter?.ownerUserId ?? null,
        ownerShelter?.rvDuesPayerUserId ?? null,
      );
      const needsFeeSync = isRvType(shelter.shelterType as ShelterType) && amperageChanged && feePayerUserId;
      if (needsFeeSync && !feeWriterBillsScope(scope)) {
        // The fee writer bills the clock year's annual rows (playa-0i3qp.11.3.17); syncing an event
        // shelter, or an annual shelter outside the clock year, would bill the wrong scope.
        feeSyncMessage = scope.eventId ? EVENT_RV_FEE_NOT_UPDATED : annualRvFeeNotUpdated(scope.year);
      } else if (needsFeeSync) {
        try {
          const fees = await calculateMemberFees(feePayerUserId, "rv", newAmperage, null, undefined, {
            orgId,
          });
          await updateMemberFees(feePayerUserId, fees.feeTierId, fees.discountCodeId, "addon", { orgId });
          invalidate.adminMemberDetail(feePayerUserId);
          feeSyncMessage = "RV amperage fee synced.";
        } catch (e) {
          logError(e, {
            action: "updateShelter.feeSync",
            extra: { shelterId, feePayerUserId, ownerUserId: ownerShelter?.ownerUserId },
          });
          feeSyncMessage = "Shelter saved, but the RV amperage fee failed to sync — check the member's fee tier.";
        }
      }

      invalidate.adminShelters();
      return { feeSyncMessage };
    },
    { action: "updateShelter" },
  );
}

/**
 * Transfer shelter ownership to a different confirmed member of the shelter.
 * Updates both `shelters.ownerUserId` (the authoritative pointer) and the
 * `is_owner` flag on the relevant `shelter_assignments` rows, which several
 * other queries read directly (e.g. sheets export, member shelter page).
 */
export async function transferShelterOwnership(scopeToken: string, shelterId: string, newOwnerUserId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const shelter = await loadShelterInScope(orgId, scope, shelterId);

      if (shelter.ownerUserId === newOwnerUserId) {
        throw new ValidationError("This member is already the shelter owner");
      }

      const oldOwnerUserId = shelter.ownerUserId;
      const rvAddonFeeMoves =
        oldOwnerUserId != null &&
        isRvType(shelter.shelterType as ShelterType) &&
        shouldMigrateRvAddonFeeOnOwnershipTransfer(oldOwnerUserId, shelter.rvDuesPayerUserId);
      // The fee writer bills the clock year's annual rows (playa-0i3qp.11.3.17). For an event
      // shelter, or an annual shelter outside the clock year (a January transfer of last year's RV),
      // neither the delete nor the insert runs: deleting the scope year's fee while billing the
      // clock year's would move money across years. The admin adjusts it by hand instead.
      const migrateRvAddonFee = rvAddonFeeMoves && feeWriterBillsScope(scope);
      const feeSyncMessage =
        rvAddonFeeMoves && !migrateRvAddonFee
          ? scope.eventId
            ? EVENT_RV_FEE_NOT_MIGRATED
            : annualRvFeeNotMigrated(scope.year)
          : undefined;

      const newOwnerAssignment = await dbAdmin.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, newOwnerUserId),
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
        ),
        columns: { id: true },
      });
      if (!newOwnerAssignment) {
        throw new ValidationError("New owner must be a confirmed member of this shelter");
      }

      // Computed outside the transaction (read-only), applied inside it so the new owner's
      // fee assignment and the old owner's fee removal commit or roll back together.
      const newOwnerFees =
        migrateRvAddonFee && shelter.rvAmperage
          ? await calculateMemberFees(newOwnerUserId, shelter.shelterType, shelter.rvAmperage, null, undefined, {
              orgId,
            })
          : null;

      await dbAdmin.transaction(async (tx) => {
        const shelterUpdates: Partial<typeof shelters.$inferInsert> = { ownerUserId: newOwnerUserId };
        if (newOwnerFees && shelter.rvDuesPayerUserId === oldOwnerUserId) {
          shelterUpdates.rvDuesPayerUserId = null;
        }

        await tx
          .update(shelters)
          .set(shelterUpdates)
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

        await tx
          .update(shelterAssignments)
          .set({ isOwner: false })
          .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));

        await tx
          .update(shelterAssignments)
          .set({ isOwner: true })
          .where(
            and(
              eq(shelterAssignments.shelterId, shelterId),
              eq(shelterAssignments.userId, newOwnerUserId),
              eq(shelterAssignments.orgId, orgId),
            ),
          );

        if (newOwnerFees) {
          await applyUserFeeAssignment(
            tx,
            newOwnerUserId,
            newOwnerFees.feeTierId,
            newOwnerFees.discountCodeId,
            "addon",
            orgId,
          );
        }

        if (newOwnerFees && oldOwnerUserId) {
          await tx
            .delete(feeAssignments)
            .where(
              and(
                eq(feeAssignments.userId, oldOwnerUserId),
                eq(feeAssignments.feeType, "addon"),
                feeScopeWhere(scope),
                eq(feeAssignments.orgId, orgId),
              ),
            );
        }
      });

      invalidate.adminShelters();
      invalidate.adminMemberDetail(newOwnerUserId);
      if (oldOwnerUserId) invalidate.adminMemberDetail(oldOwnerUserId);
      return { feeSyncMessage };
    },
    { action: "transferShelterOwnership" },
  );
}

export async function adminDeleteShelter(scopeToken: string, shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const shelter = await loadShelterInScope(orgId, scope, shelterId);

      // Wrap fee cleanup + shelter delete in a tx so a failure on shelter
      // delete rolls back the fee row delete — billing state never ends up
      // partially cleaned. The fee row is the shelter's scope's (its event, or
      // the scope year's annual row), never the server clock's year (ADR-132).
      await dbAdmin.transaction(async (tx) => {
        if (isRvType(shelter.shelterType as ShelterType) && shelter.ownerUserId) {
          await tx
            .delete(feeAssignments)
            .where(
              and(
                eq(feeAssignments.userId, shelter.ownerUserId),
                eq(feeAssignments.feeType, "addon"),
                feeScopeWhere(scope),
                eq(feeAssignments.orgId, orgId),
              ),
            );
        }

        await tx.delete(shelters).where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
      });

      invalidate.adminShelters();
    },
    { action: "adminDeleteShelter" },
  );
}
