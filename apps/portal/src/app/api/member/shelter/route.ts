import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { feeAssignments, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import {
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  SHELTER_TYPES,
  type ShelterType,
} from "@playa-os/portal-data/contracts/shelters";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { insertEventFeeAssignmentIfAbsent } from "@playa-os/portal-data/services/fee-assignment-updater";
import {
  applyUserFeeAssignment,
  calculateMemberFees,
  type FeeScope,
  isFeeTierNotFoundError,
} from "@playa-os/portal-data/services/fee-calculator";
import { createShelterChecked } from "@playa-os/portal-data/shelters/create-checked";
import { hasEventShelterEligibility } from "@playa-os/portal-data/shelters/event-eligibility";
import { addonFeeWhere } from "@playa-os/portal-data/shelters/owner";
import { lockShelterProfiles } from "@playa-os/portal-data/shelters/profile-lock";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import {
  ConflictError,
  contractPreconditionMessage,
  EventReadOnlyError,
  NotFoundError,
  ValidationError,
} from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, count, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";

import { getMemberApiEventScope, isRefusedForArchivedEvent } from "@/lib/member-api-scope";
import { apiEventScopeError, type RenderableEventScope } from "@/lib/request-event-scope";

/** Shelters in the request's scope: the event's own, or the configured year's event-less rows. */
function sheltersInScope(scope: RenderableEventScope): SQL | undefined {
  return scope.kind === "event"
    ? eq(shelters.eventId, scope.event.id)
    : and(isNull(shelters.eventId), eq(shelters.year, scope.year));
}

/**
 * The scope a PATCH or DELETE may write in, or the error response (playa-0i3qp.11.29). The shelter
 * lookup is filtered by this scope, so a shelter of another event, or a legacy row with no event
 * and no year, is "not found" before ownership is checked and its existence is not leaked. The
 * member Server Actions refuse the same rows.
 */
async function writeScopeOrError(
  user: Parameters<typeof getMemberApiEventScope>[0],
  operation: "mutate_confirmed_own" | "mutate_own",
  failure: string,
): Promise<RenderableEventScope | Response> {
  const scope = await getMemberApiEventScope(user, operation);
  if (scope.kind === "year_required" && scope.reason === "no_active_year") {
    return apiError("No active camp year", 400);
  }
  if (scope.kind !== "event" && scope.kind !== "annual") {
    // An archived event answers 403 read-only, as a write that reached assertEventWritable does.
    if (await isRefusedForArchivedEvent(user, scope)) return apiError(EventReadOnlyError.MESSAGE, 403);
    return apiEventScopeError(scope) ?? apiError(failure, 500);
  }
  return scope;
}

const createShelterSchema = z.object({
  shelterType: z.enum(SHELTER_TYPES),
  name: z.string().max(100).optional().nullable(),
  maxOccupants: z.number().int().min(1).max(20).default(1),
  rvLengthFt: z.number().int().min(10).max(50).optional().nullable(),
  rvAmperage: z.number().int().optional().nullable(),
  shelterLengthFt: z.number().min(1).max(100).optional().nullable(),
  shelterWidthFt: z.number().min(1).max(100).optional().nullable(),
  shelterHeightFt: z.number().min(1).max(100).optional().nullable(),
  needsPower: z.boolean().default(false),
  needsPumping: z.boolean().default(false),
  shelterDescription: z.string().optional().nullable(),
});

const updateShelterSchema = z.object({
  shelterId: z.string().uuid(),
  name: z.string().max(100).optional().nullable(),
  maxOccupants: z.number().int().min(1).max(20).optional(),
  rvLengthFt: z.number().int().min(10).max(50).optional().nullable(),
  rvAmperage: z.number().int().optional().nullable(),
  shelterLengthFt: z.number().min(1).max(100).optional().nullable(),
  shelterWidthFt: z.number().min(1).max(100).optional().nullable(),
  shelterHeightFt: z.number().min(1).max(100).optional().nullable(),
  needsPower: z.boolean().optional(),
  needsPumping: z.boolean().optional(),
  shelterDescription: z.string().optional().nullable(),
});

const deleteShelterSchema = z.object({
  shelterId: z.string().uuid(),
});

/**
 * GET /api/member/shelter
 * Returns the scope's shelters and the authenticated member's assignments in them.
 * Query: eventId (forwarded by middleware) selects the event; without it, the configured active
 * camp year's event, or its event-less shelters. No configured year: empty lists. Never the clock.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const scope = await getMemberApiEventScope(user);
    if (scope.kind === "year_required" && scope.reason === "no_active_year") {
      return apiSuccess({ shelters: [], myAssignments: [] });
    }
    if (scope.kind !== "event" && scope.kind !== "annual") {
      return apiEventScopeError(scope) ?? apiError("Failed to fetch shelters", 500);
    }
    const orgId = user.orgId;
    const inScope = sheltersInScope(scope);

    // The member's assignments to shelters in scope, with shelter details
    const assignmentRows = await dbAdmin
      .select({
        assignmentId: shelterAssignments.id,
        shelterId: shelterAssignments.shelterId,
        isOwner: shelterAssignments.isOwner,
        status: shelterAssignments.status,
        shelterId2: shelters.id,
        shelterName: shelters.name,
        shelterType: shelters.shelterType,
        maxOccupants: shelters.maxOccupants,
        rvLengthFt: shelters.rvLengthFt,
        rvAmperage: shelters.rvAmperage,
        shelterLengthFt: shelters.shelterLengthFt,
        shelterWidthFt: shelters.shelterWidthFt,
        shelterHeightFt: shelters.shelterHeightFt,
        needsPower: shelters.needsPower,
        needsPumping: shelters.needsPumping,
        shelterDescription: shelters.shelterDescription,
      })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId), inScope))
      .where(and(eq(shelterAssignments.userId, user.id), eq(shelterAssignments.orgId, orgId)));

    // Every shelter in scope (for browsing/joining)
    const allShelterRows = await dbAdmin
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
        maxOccupants: shelters.maxOccupants,
        ownerUserId: shelters.ownerUserId,
      })
      .from(shelters)
      .where(and(inScope, eq(shelters.orgId, orgId)))
      .orderBy(shelters.name);

    // Get occupant counts for all shelters
    const allShelterIds = allShelterRows.map((s) => s.id);
    const occupantCounts =
      allShelterIds.length > 0
        ? await dbAdmin
            .select({ shelterId: shelterAssignments.shelterId, cnt: count() })
            .from(shelterAssignments)
            .where(and(inArray(shelterAssignments.shelterId, allShelterIds), eq(shelterAssignments.orgId, orgId)))
            .groupBy(shelterAssignments.shelterId)
        : [];
    const occupantCountMap = new Map(occupantCounts.map((r) => [r.shelterId, Number(r.cnt)]));

    const shelterList = allShelterRows.map((s) => ({
      id: s.id,
      name: s.name,
      shelterType: s.shelterType,
      maxOccupants: s.maxOccupants,
      currentOccupants: occupantCountMap.get(s.id) ?? 0,
      isOwner: s.ownerUserId === user.id,
    }));

    const myAssignments = assignmentRows.map((a) => ({
      assignmentId: a.assignmentId,
      shelterId: a.shelterId,
      isOwner: a.isOwner,
      status: a.status,
      shelter: a.shelterId2
        ? {
            id: a.shelterId2,
            name: a.shelterName,
            shelterType: a.shelterType,
            maxOccupants: a.maxOccupants,
            rvLengthFt: a.rvLengthFt,
            rvAmperage: a.rvAmperage,
            shelterLengthFt: a.shelterLengthFt,
            shelterWidthFt: a.shelterWidthFt,
            shelterHeightFt: a.shelterHeightFt,
            needsPower: a.needsPower,
            needsPumping: a.needsPumping,
            shelterDescription: a.shelterDescription,
          }
        : null,
    }));

    return apiSuccess({ shelters: shelterList, myAssignments });
  } catch (err) {
    logError(err, { action: "member/shelter" });
    return apiError("Failed to fetch shelters", 500);
  }
}

/**
 * POST /api/member/shelter
 * Creates a new shelter for the authenticated member.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = createShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const {
      shelterType,
      name,
      maxOccupants,
      rvLengthFt,
      rvAmperage,
      shelterLengthFt,
      shelterWidthFt,
      shelterHeightFt,
      needsPower,
      needsPumping,
      shelterDescription,
    } = validated.data;

    // Use DBC contract to validate shelter data
    assertValidShelterData({
      shelter_type: shelterType,
      name,
      max_occupants: maxOccupants,
      rv_length_ft: rvLengthFt ?? null,
      rv_amperage: rvAmperage ?? null,
      shelter_length_ft: shelterLengthFt ?? null,
      shelter_width_ft: shelterWidthFt ?? null,
      shelter_height_ft: shelterHeightFt ?? null,
      needs_power: needsPower,
      needs_pumping: needsPumping,
      shelter_description: shelterDescription ?? null,
    });

    const scope = await getMemberApiEventScope(user, "mutate_confirmed_own");
    if (scope.kind === "year_required" && scope.reason === "no_active_year") {
      return apiError("No active camp year", 400);
    }
    if (scope.kind !== "event" && scope.kind !== "annual") {
      return apiEventScopeError(scope) ?? apiError("Failed to create shelter", 500);
    }
    const orgId = user.orgId;
    const userId = user.id.toLowerCase();
    const eventId = scope.kind === "event" ? scope.event.id.toLowerCase() : null;
    // An event's fee row stores no year; an annual one bills the configured year (ADR-132).
    const feeScope: FeeScope = eventId ? { year: null, eventId } : { year: scope.year, eventId: null };
    const billsRv = isRvType(shelterType) && !!rvAmperage;
    let rvFee: { feeTierId: string; discountCodeId: string | null } | null = null;

    // One transaction (createShelterChecked): the org, the owner's profile, the event FOR SHARE, then
    // these checks and writes. The duplicate, the event's participation and the fee tier are read
    // under the same locks as the insert (event-row-lock-order.md).
    const shelter = await createShelterChecked(
      orgId,
      {
        ownerUserId: userId,
        name: name || null,
        shelterType,
        rvLengthFt: rvLengthFt ?? null,
        rvAmperage: rvAmperage ?? null,
        shelterLengthFt: shelterLengthFt ?? null,
        shelterWidthFt: shelterWidthFt ?? null,
        shelterHeightFt: shelterHeightFt ?? null,
        needsPower,
        needsPumping,
        shelterDescription: shelterDescription || null,
        maxOccupants,
        year: scope.year,
        eventId,
      },
      {
        beforeInsert: async (tx) => {
          if (eventId && !(await hasEventShelterEligibility(tx, { orgId, eventId, profileId: userId }))) {
            throw new NotFoundError("Selected event");
          }
          const [existing] = await tx
            .select({ id: shelters.id })
            .from(shelters)
            .where(and(eq(shelters.orgId, orgId), eq(shelters.ownerUserId, userId), sheltersInScope(scope)))
            .limit(1);
          if (existing) {
            throw new ConflictError(`You already have a shelter registered for this ${eventId ? "event" : "year"}`);
          }
          if (!billsRv) return;
          const fees = await calculateMemberFees(userId, shelterType, rvAmperage ?? null, null, undefined, {
            orgId,
            scope: feeScope,
            client: tx,
          });
          if (eventId) {
            const [addon] = await tx
              .select({ feeTierId: feeAssignments.feeTierId })
              .from(feeAssignments)
              .where(addonFeeWhere(orgId, userId, { year: null, eventId }))
              .limit(1);
            if (addon && addon.feeTierId !== fees.feeTierId) {
              throw new ConflictError("An RV add-on fee is already assigned for this event");
            }
          }
          rvFee = { feeTierId: fees.feeTierId, discountCodeId: fees.discountCodeId };
        },
        afterInsert: async (tx, created) => {
          await tx.insert(shelterAssignments).values({
            shelterId: created.id,
            eventId,
            userId,
            isOwner: true,
            status: "confirmed",
            orgId,
          });
          const fee = rvFee as { feeTierId: string; discountCodeId: string | null } | null;
          if (!fee) return;
          if (!eventId) {
            await applyUserFeeAssignment(tx, userId, fee.feeTierId, fee.discountCodeId, "addon", orgId, feeScope);
            return;
          }
          // Never overwrite an event add-on another writer (admin assign_fee) committed after the
          // check in beforeInsert: refuse, and the shelter rolls back with it.
          const held = await insertEventFeeAssignmentIfAbsent(tx, {
            userId,
            feeTierId: fee.feeTierId,
            feeType: "addon",
            orgId,
            eventId,
          });
          if (held !== fee.feeTierId) throw new ConflictError("An RV add-on fee is already assigned for this event");
        },
      },
    );

    // Fire-and-forget admin notification
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { name: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
    });
    notifyAdminsOfMemberChange({
      memberName: profile?.name || "A member",
      memberId: user.id,
      changeType: "Shelter",
      changeDetails: [`Registered a new ${shelterType} shelter: "${name || "Unnamed"}"`],
      orgId,
    });

    return apiSuccess({ shelterId: shelter.id }, 201);
  } catch (err) {
    // Missing/invalid contract fields (e.g. height on a dimensioned shelter) are
    // a 400, not a 500 — mirror the server action's ValidationError mapping.
    const contractMessage = contractPreconditionMessage(err);
    if (contractMessage) return apiError(contractMessage, 400);
    if (err instanceof ConflictError) return apiError(err.message, 409);
    if (err instanceof NotFoundError) return apiError(err.message, 404);
    if (err instanceof EventReadOnlyError) return apiError(err.message, 403);
    if (err instanceof ValidationError || isFeeTierNotFoundError(err)) return apiError(err.message, 400);
    logError(err, { action: "member/shelter" });
    const message = err instanceof Error ? err.message : "Failed to create shelter";
    return apiError(message, 500);
  }
}

/**
 * PATCH /api/member/shelter
 * Updates an existing shelter (owner only).
 */
export async function PATCH(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = updateShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId, ...updateFields } = validated.data;
    const orgId = user.orgId;
    const scope = await writeScopeOrError(user, "mutate_confirmed_own", "Failed to update shelter");
    if (scope instanceof Response) return scope;

    // The shelter row, then its event FOR SHARE, are held to commit, so an archive of the event waits
    // for this edit and an edit started during an archive is refused (ADR-132, playa-0i3qp.11.2.33).
    const outcome = await dbAdmin.transaction(async (tx) => {
      // Lock order (event-row-lock-order.md): the org, then the member's profile, before the shelter
      // and the event. The add-on fee upsert references both; reached late, the member's registration
      // holding the profile and waiting for the event could deadlock with this edit.
      await lockOrgKeyShare(tx, orgId);
      await lockShelterProfiles(tx, orgId, [user.id]);
      const [shelter] = await tx
        .select({
          id: shelters.id,
          ownerUserId: shelters.ownerUserId,
          shelterType: shelters.shelterType,
          eventId: shelters.eventId,
          year: shelters.year,
        })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId), sheltersInScope(scope)))
        .for("update")
        .limit(1);

      if (!shelter) return apiError("Shelter not found", 404);
      if (shelter.ownerUserId !== user.id) return apiError("You can only edit your own shelter", 403);
      await assertEventWritable(tx, orgId, shelter.eventId);

      // Validate update via DBC contract
      const shelterType = shelter.shelterType as ShelterType;
      assertValidShelterUpdate(shelterType, {
        name: updateFields.name,
        max_occupants: updateFields.maxOccupants,
        rv_length_ft: updateFields.rvLengthFt,
        rv_amperage: updateFields.rvAmperage,
        shelter_length_ft: updateFields.shelterLengthFt,
        shelter_width_ft: updateFields.shelterWidthFt,
        shelter_height_ft: updateFields.shelterHeightFt,
        needs_power: updateFields.needsPower,
        needs_pumping: updateFields.needsPumping,
        shelter_description: updateFields.shelterDescription,
      });

      // Build camelCase update object for Drizzle
      const updates: Record<string, unknown> = {};
      if (updateFields.name !== undefined) updates.name = updateFields.name || null;
      if (updateFields.maxOccupants !== undefined) updates.maxOccupants = updateFields.maxOccupants;
      if (isRvType(shelterType)) {
        if (updateFields.rvLengthFt !== undefined) updates.rvLengthFt = updateFields.rvLengthFt;
        if (updateFields.rvAmperage !== undefined) updates.rvAmperage = updateFields.rvAmperage;
        if (updateFields.rvAmperage) {
          // The fee is written on this transaction, so it commits or rolls back with the shelter update.
          // It is billed where the shelter belongs: its event, or its annual year (playa-0i3qp.11.3.17).
          // The scoped lookup never returns a legacy row with no year, so this is never clock-billed.
          const scope: FeeScope = { year: shelter.year, eventId: shelter.eventId };
          // Fee lookups read on tx: a second dbAdmin checkout while this transaction holds its
          // connection and row locks can exhaust the small pool.
          const fees = await calculateMemberFees(user.id, "rv", updateFields.rvAmperage, null, undefined, {
            orgId,
            scope,
            client: tx,
          });
          await applyUserFeeAssignment(tx, user.id, fees.feeTierId, fees.discountCodeId, "addon", orgId, scope);
        }
      }
      if (isDimensionedType(shelterType as ShelterType)) {
        if (updateFields.shelterLengthFt !== undefined)
          updates.shelterLengthFt = updateFields.shelterLengthFt ? String(updateFields.shelterLengthFt) : null;
        if (updateFields.shelterWidthFt !== undefined)
          updates.shelterWidthFt = updateFields.shelterWidthFt ? String(updateFields.shelterWidthFt) : null;
        if (updateFields.shelterHeightFt !== undefined)
          updates.shelterHeightFt = updateFields.shelterHeightFt ? String(updateFields.shelterHeightFt) : null;
      }
      if (["car", "truck", "van"].includes(shelterType)) {
        if (updateFields.needsPower !== undefined) updates.needsPower = updateFields.needsPower;
        if (updateFields.needsPumping !== undefined) updates.needsPumping = updateFields.needsPumping;
      }
      if (shelterType === "other" && updateFields.shelterDescription !== undefined) {
        updates.shelterDescription = updateFields.shelterDescription ?? null;
      }

      await tx
        .update(shelters)
        .set(updates as Parameters<ReturnType<typeof tx.update>["set"]>[0])
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
      return shelter.shelterType as ShelterType;
    });
    if (outcome instanceof Response) return outcome;
    const shelterType = outcome;

    // Fire-and-forget admin notification
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { name: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
    });
    notifyAdminsOfMemberChange({
      memberName: profile?.name || "A member",
      memberId: user.id,
      changeType: "Shelter",
      changeDetails: [`Updated their ${shelterType} shelter`],
      orgId,
    });

    return apiSuccess({ success: true });
  } catch (err) {
    const contractMessage = contractPreconditionMessage(err);
    if (contractMessage) return apiError(contractMessage, 400);
    if (err instanceof EventReadOnlyError) return apiError(err.message, 403);
    if (err instanceof ValidationError || isFeeTierNotFoundError(err)) return apiError(err.message, 400);
    logError(err, { action: "member/shelter" });
    const message = err instanceof Error ? err.message : "Failed to update shelter";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/member/shelter
 * Deletes the authenticated member's shelter (owner only).
 * Body: { shelterId: string }
 */
export async function DELETE(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = deleteShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId } = validated.data;
    const orgId = user.orgId;
    // Deleting is cleanup: ownership is still checked below, but not confirmed participation.
    const scope = await writeScopeOrError(user, "mutate_own", "Failed to delete shelter");
    if (scope instanceof Response) return scope;

    // Deleting also removes an add-on fee, a ledger change: an archived event refuses it like any write.
    const shelter = await dbAdmin.transaction(async (tx) => {
      const [shelter] = await tx
        .select({
          id: shelters.id,
          ownerUserId: shelters.ownerUserId,
          shelterType: shelters.shelterType,
          name: shelters.name,
          eventId: shelters.eventId,
          year: shelters.year,
        })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId), sheltersInScope(scope)))
        .for("update")
        .limit(1);

      if (!shelter) return apiError("Shelter not found", 404);
      if (shelter.ownerUserId !== user.id) return apiError("You can only delete your own shelter", 403);
      await assertEventWritable(tx, orgId, shelter.eventId);

      // Clean up the RV/trailer addon fee where the shelter's own scope keeps it: its event, or its
      // annual year. Never the server clock's year. The scoped lookup never returns a legacy row with
      // no year; the guard stays so such a row could never reach a fee cleanup without a scope.
      if (isRvType(shelter.shelterType as ShelterType) && (shelter.eventId !== null || shelter.year !== null)) {
        await tx
          .delete(feeAssignments)
          .where(addonFeeWhere(orgId, user.id, { year: shelter.year, eventId: shelter.eventId }));
      }

      // Delete shelter (assignments cascade)
      await tx.delete(shelters).where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
      return shelter;
    });
    if (shelter instanceof Response) return shelter;

    // Fire-and-forget admin notification
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { name: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
    });
    notifyAdminsOfMemberChange({
      memberName: profile?.name || "A member",
      memberId: user.id,
      changeType: "Shelter",
      changeDetails: [`Deleted their ${shelter.shelterType} shelter "${shelter.name || "Unnamed"}"`],
      orgId,
    });

    return apiSuccess({ success: true });
  } catch (err) {
    if (err instanceof EventReadOnlyError) return apiError(err.message, 403);
    logError(err, { action: "member/shelter" });
    const message = err instanceof Error ? err.message : "Failed to delete shelter";
    return apiError(message, 500);
  }
}
