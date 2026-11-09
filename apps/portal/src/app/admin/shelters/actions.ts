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
} from "@playa-os/portal-data/contracts/shelters";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { applyUserFeeAssignment, calculateMemberFees } from "@playa-os/portal-data/services/fee-calculator";
import { isFeeTierNotFoundError } from "@playa-os/portal-data/services/fee-scope";
import { applyAdminShelterOperation } from "@playa-os/portal-data/shelters/admin-operations";
import { hasEventShelterEligibility } from "@playa-os/portal-data/shelters/event-eligibility";
import { OwnerShelterError } from "@playa-os/portal-data/shelters/owner";
import { lockShelterFeeProfile, lockShelterProfiles } from "@playa-os/portal-data/shelters/profile-lock";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { requireOperationsScope } from "@/lib/operations-event-scope";

import { type AdminShelterScope, assertShelterInScope, feeScopeWhere, toShelterScope } from "./shelter-scope";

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

type ShelterTx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/**
 * Lock the shelter, then hold its event FOR SHARE until commit (ADR-132: an archived event's shelters
 * are read-only, for admins too). `requireOperationsScope` refuses an archived event before the
 * write, but an archive can commit after that check; this closes the race. The shelter comes before
 * the event, and before its add-on fee (event-row-lock-order.md).
 *
 * The shelter is locked FOR NO KEY UPDATE by default: it serializes with the other shelter writers
 * but does not block an assignment or fee insert's foreign-key FOR KEY SHARE on it. Only a delete
 * (or a write that changes `shelters.id`) passes "update".
 */
async function lockShelterForWrite(
  tx: ShelterTx,
  orgId: string,
  shelterId: string,
  mode: "no key update" | "update" = "no key update",
) {
  const [locked] = await tx
    .select({ id: shelters.id, eventId: shelters.eventId })
    .from(shelters)
    .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
    .for(mode);
  if (!locked) throw new NotFoundError("Shelter");
  await assertEventWritable(tx, orgId, locked.eventId);
  return locked;
}

export async function approveShelterAssignment(scopeToken: string, assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const assignment = await loadAssignmentInScope(orgId, scope, assignmentId);

      assertValidAssignmentTransition(assignment.status as ShelterAssignmentStatus, "confirmed");

      await dbAdmin.transaction(async (tx) => {
        await lockShelterForWrite(tx, orgId, assignment.shelterId);
        await tx
          .update(shelterAssignments)
          .set({ status: "confirmed" })
          .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));
      });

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

      await dbAdmin.transaction(async (tx) => {
        await lockShelterForWrite(tx, orgId, assignment.shelterId);
        await tx
          .delete(shelterAssignments)
          .where(and(eq(shelterAssignments.id, assignmentId), eq(shelterAssignments.orgId, orgId)));
      });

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
      await dbAdmin.transaction(async (tx) => {
        // Lock order (event-row-lock-order.md): the org and the member, which the insert references
        // through its foreign keys, then the shelter, then the event, then the participation.
        await lockOrgKeyShare(tx, orgId);
        const member = await lockShelterProfiles(tx, orgId, [userId]);
        if (!member.has(userId)) throw new NotFoundError("Member");
        await lockShelterForWrite(tx, orgId, shelterId);
        // An event place needs confirmed, attending participation in the published event, even when
        // `force` skips capacity. The check locks the participation row, so it shares the insert's tx.
        if (eventId && !(await hasEventShelterEligibility(tx, { orgId, eventId, profileId: userId })))
          throw new ValidationError("Member must be a confirmed, attending participant of this event");
        await tx.insert(shelterAssignments).values(assignment);
      });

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

      await dbAdmin.transaction(async (tx) => {
        await lockShelterForWrite(tx, orgId, shelterId);
        await tx
          .update(shelters)
          .set({ mapX, mapY })
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
      });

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

      await dbAdmin.transaction(async (tx) => {
        await lockShelterForWrite(tx, orgId, shelterId);
        await tx
          .update(shelters)
          .set({ mapX: null, mapY: null })
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
      });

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

      // RV amperage drives an addon fee tier (see member/onboarding/actions.ts for the dues-payer
      // rule), billed in the shelter's scope: its event, or its annual year (ADR-132). The tier is
      // read before any write, so a missing tier aborts the whole update and names the tier to add.
      const newAmperage = data.rv_amperage;
      const amperageChanged = newAmperage != null && newAmperage !== shelter.rvAmperage;
      const payerUserId = resolveRvAddonFeePayerUserId(shelter.ownerUserId, shelter.rvDuesPayerUserId);
      const feePayerUserId =
        isRvType(shelter.shelterType as ShelterType) && amperageChanged && payerUserId ? payerUserId : null;
      const feeSyncMessage = await dbAdmin.transaction(async (tx) => {
        // The tier lookups run on this transaction's connection, not a second one from the pool.
        const fees =
          feePayerUserId && newAmperage != null
            ? await scopedRvAddonFees(tx, feePayerUserId, shelter.shelterType, newAmperage, orgId, scope)
            : null;
        // Lock order (event-row-lock-order.md), as in applyAdminShelterOperation: the org (the fee
        // insert references it), the member's profile, then the shelter, then the event.
        if (fees && feePayerUserId) {
          await lockOrgKeyShare(tx, orgId);
          await lockShelterFeeProfile(tx, orgId, feePayerUserId);
        }
        const [locked] = await tx
          .select({
            ownerUserId: shelters.ownerUserId,
            rvDuesPayerUserId: shelters.rvDuesPayerUserId,
            rvAmperage: shelters.rvAmperage,
          })
          .from(shelters)
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
          .for("update");
        if (!locked) throw new NotFoundError("Shelter");
        await assertEventWritable(tx, orgId, shelter.eventId);
        // Checked for every RV amperage change, including one with no payer at load: a transfer that
        // landed since the load would otherwise leave its new owner unbilled.
        const billable = isRvType(shelter.shelterType as ShelterType) && amperageChanged;
        // Any submitted amperage, changed or not, overwrites the stored one, and the fee sync above was
        // decided against the load. A member edit committed since then (new amperage plus its fee) would
        // otherwise be overwritten with no fee sync, leaving the stored amperage and the fee apart.
        const amperageSubmitted = isRvType(shelter.shelterType as ShelterType) && data.rv_amperage !== undefined;
        if (
          (billable &&
            (locked.ownerUserId !== shelter.ownerUserId || locked.rvDuesPayerUserId !== shelter.rvDuesPayerUserId)) ||
          (amperageSubmitted && locked.rvAmperage !== shelter.rvAmperage)
        )
          throw new ConflictError("Shelter changed; reload and retry");

        await tx
          .update(shelters)
          .set(updates)
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));

        if (!fees || !feePayerUserId) return undefined;
        return syncRvAddonFee(tx, { orgId, scope, shelterId, feePayerUserId, feeTierId: fees.feeTierId });
      });

      if (shelter.ownerUserId) {
        try {
          identifyFromDb(shelter.ownerUserId);
        } catch {
          // fire-and-forget
        }
      }
      if (feeSyncMessage === RV_FEE_SYNCED && feePayerUserId) invalidate.adminMemberDetail(feePayerUserId);

      invalidate.adminShelters();
      return { feeSyncMessage };
    },
    { action: "updateShelter" },
  );
}

const RV_FEE_SYNCED = "RV amperage fee synced.";

/** The RV add-on tier in the shelter's scope. A missing tier is refused with its name (abort). */
async function scopedRvAddonFees(
  tx: ShelterTx,
  feePayerUserId: string,
  shelterType: string,
  amperage: number,
  orgId: string,
  scope: AdminShelterScope,
) {
  try {
    return await calculateMemberFees(feePayerUserId, shelterType, amperage, null, undefined, {
      orgId,
      scope,
      client: tx,
    });
  } catch (e) {
    if (isFeeTierNotFoundError(e)) throw new ValidationError(e.message);
    throw e;
  }
}

/**
 * Write the payer's add-on fee in the shelter's scope, inside a savepoint: a failed write (e.g. an
 * event payer with no participation row) rolls back only the fee, keeps the shelter edit, and is
 * reported to the admin rather than leaving billing silently wrong.
 */
async function syncRvAddonFee(
  tx: ShelterTx,
  input: { orgId: string; scope: AdminShelterScope; shelterId: string; feePayerUserId: string; feeTierId: string },
): Promise<string> {
  try {
    await tx.transaction((savepoint) =>
      applyUserFeeAssignment(savepoint, input.feePayerUserId, input.feeTierId, null, "addon", input.orgId, input.scope),
    );
    return RV_FEE_SYNCED;
  } catch (e) {
    logError(e, {
      action: "updateShelter.feeSync",
      extra: { shelterId: input.shelterId, feePayerUserId: input.feePayerUserId },
    });
    return "Shelter saved, but the RV amperage fee failed to sync — check the member's fee tier.";
  }
}

/** Portal copy of an OwnerShelterError from the shared shelter operation. */
function toActionError(error: unknown): unknown {
  if (!(error instanceof OwnerShelterError)) return error;
  if (error.code === "conflict") return new ConflictError(error.message);
  if (error.code === "forbidden") return new ForbiddenError(error.message);
  if (error.code === "not_found") return new NotFoundError(error.message.replace(/ not found$/, ""));
  return new ValidationError(error.message);
}

/**
 * Transfer shelter ownership to a different confirmed member of the shelter, through the shared
 * admin shelter operation (playa-0i3qp.11.3.17): it locks the new owner and the scope's shelters,
 * refuses an owner who already holds a shelter in the scope, mirrors `is_owner`, and moves an
 * owner-paid RV add-on fee within the shelter's event or annual year in the same transaction. A
 * missing RV tier aborts the transfer and names the tier to add.
 */
export async function transferShelterOwnership(scopeToken: string, shelterId: string, newOwnerUserId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireShelterScope(scopeToken);
      const shelter = await loadShelterInScope(orgId, scope, shelterId);

      if (shelter.ownerUserId === newOwnerUserId) {
        throw new ValidationError("This member is already the shelter owner");
      }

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

      try {
        await applyAdminShelterOperation(orgId, { action: "transfer", shelterId, newOwnerUserId }, scope);
      } catch (error) {
        throw toActionError(error);
      }

      invalidate.adminShelters();
      invalidate.adminMemberDetail(newOwnerUserId);
      if (shelter.ownerUserId) invalidate.adminMemberDetail(shelter.ownerUserId);
      const result: { feeSyncMessage?: string } = {};
      return result;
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
        // Lock order (event-row-lock-order.md): a shelter's row before its add-on fee. The member
        // edit and delete lock the shelter, then write the fee; deleting the fee first here could
        // deadlock with them (40P01).
        // ADR-132: an archived event's shelter is read-only, cleanup included; the event check comes
        // after the shelter lock and before any delete.
        await lockShelterForWrite(tx, orgId, shelterId, "update");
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
