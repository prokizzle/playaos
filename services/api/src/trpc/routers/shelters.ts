import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

// Import schema tables from packages/db via relative path
// (services/api does not yet declare @playa-os/db as a workspace dependency)
import { feeAssignments, shelterAssignments, shelters } from "../../../../../packages/db/src/schema/schema";
import { ConflictError, NotFoundError } from "../../lib/errors";
import { adminProcedure, protectedProcedure, router } from "../trpc";

/**
 * Shelters router — shelter CRUD, assignments, and invitations.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/shelters/actions.ts
 *   - src/app/(app)/(portal)/member/shelter/actions.ts
 */

// ── Shelter type helpers (ported from src/lib/contracts/shelters.ts) ──

const RV_TYPES = ["rv", "trailer"] as const;
const DIMENSIONED_TYPES = ["shiftpod", "tent", "hexayurt"] as const;
const VEHICLE_TYPES = ["car", "truck", "van"] as const;

function isRvType(type: string): boolean {
  return (RV_TYPES as readonly string[]).includes(type);
}

function isDimensionedType(type: string): boolean {
  return (DIMENSIONED_TYPES as readonly string[]).includes(type);
}

function isVehicleType(type: string): boolean {
  return (VEHICLE_TYPES as readonly string[]).includes(type);
}

/**
 * Build the conditional update fields based on shelter type.
 * Shared by admin and member update procedures.
 */
function buildShelterUpdateFields(
  shelterType: string,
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
): Record<string, unknown> {
  const updates: Record<string, unknown> = {
    name: data.name || null,
    maxOccupants: data.max_occupants || 1,
  };

  if (isRvType(shelterType)) {
    updates.rvLengthFt = data.rv_length_ft;
    updates.rvAmperage = data.rv_amperage;
  }

  if (isDimensionedType(shelterType)) {
    updates.shelterLengthFt = data.shelter_length_ft != null ? String(data.shelter_length_ft) : null;
    updates.shelterWidthFt = data.shelter_width_ft != null ? String(data.shelter_width_ft) : null;
    updates.shelterHeightFt = data.shelter_height_ft != null ? String(data.shelter_height_ft) : null;
  }

  if (isVehicleType(shelterType)) {
    updates.needsPower = data.needs_power ?? false;
    updates.needsPumping = data.needs_pumping ?? false;
  }

  if (shelterType === "other") {
    updates.shelterDescription = data.shelter_description ?? null;
  }

  return updates;
}

// ── Zod schemas ──

const shelterUpdateDataSchema = z.object({
  name: z.string().nullish(),
  max_occupants: z.number().optional(),
  rv_length_ft: z.number().nullish(),
  rv_amperage: z.number().nullish(),
  shelter_length_ft: z.number().nullish(),
  shelter_width_ft: z.number().nullish(),
  shelter_height_ft: z.number().nullish(),
  needs_power: z.boolean().optional(),
  needs_pumping: z.boolean().optional(),
  shelter_description: z.string().nullish(),
});

export const sheltersRouter = router({
  // ---------------------------------------------------------------------------
  // Admin actions
  // ---------------------------------------------------------------------------

  /** Port from admin/shelters/actions.ts — approveShelterAssignment */
  approveShelterAssignment: adminProcedure
    .input(z.object({ assignmentId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(and(eq(shelterAssignments.id, input.assignmentId), eq(shelterAssignments.orgId, ctx.orgId)));
    }),

  /** Port from admin/shelters/actions.ts — removeShelterAssignment */
  removeShelterAssignment: adminProcedure
    .input(z.object({ assignmentId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Fetch assignment before deleting for potential contact sync
      const [assignment] = await ctx.dbAdmin
        .select({ userId: shelterAssignments.userId })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.id, input.assignmentId), eq(shelterAssignments.orgId, ctx.orgId)))
        .limit(1);

      await ctx.dbAdmin
        .delete(shelterAssignments)
        .where(and(eq(shelterAssignments.id, input.assignmentId), eq(shelterAssignments.orgId, ctx.orgId)));

      // TODO: Sync contact properties via analytics/push service when migrated
      if (assignment?.userId) {
        // TODO: identifyFromDb(assignment.userId) equivalent
      }
    }),

  /** Port from admin/shelters/actions.ts — adminAssignToShelter */
  adminAssignToShelter: adminProcedure
    .input(z.object({ shelterId: z.string(), userId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Check if already assigned
      const [existing] = await ctx.dbAdmin
        .select({ id: shelterAssignments.id })
        .from(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.shelterId, input.shelterId),
            eq(shelterAssignments.userId, input.userId),
            eq(shelterAssignments.orgId, ctx.orgId),
          ),
        )
        .limit(1);

      if (existing) {
        throw new ConflictError("Member is already assigned to this shelter");
      }

      await ctx.dbAdmin.insert(shelterAssignments).values({
        shelterId: input.shelterId,
        userId: input.userId,
        isOwner: false,
        status: "confirmed",
        orgId: ctx.orgId,
      });

      // TODO: Sync contact properties via analytics/push service when migrated
    }),

  /** Port from admin/shelters/actions.ts — updateShelterPlacement */
  updateShelterPlacement: adminProcedure
    .input(z.object({ shelterId: z.string(), mapX: z.number(), mapY: z.number() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(shelters)
        .set({ mapX: input.mapX, mapY: input.mapY })
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)));
    }),

  /** Port from admin/shelters/actions.ts — clearShelterPlacement */
  clearShelterPlacement: adminProcedure.input(z.object({ shelterId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .update(shelters)
      .set({ mapX: null, mapY: null })
      .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)));
  }),

  /** Port from admin/shelters/actions.ts — updateShelter (admin) */
  adminUpdateShelter: adminProcedure
    .input(z.object({ shelterId: z.string(), data: shelterUpdateDataSchema }))
    .mutation(async ({ input, ctx }) => {
      // Get shelter type to apply conditional field logic
      const [shelter] = await ctx.dbAdmin
        .select({ shelterType: shelters.shelterType, ownerUserId: shelters.ownerUserId })
        .from(shelters)
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)))
        .limit(1);

      if (!shelter) {
        throw new NotFoundError("Shelter", input.shelterId);
      }

      const updates = buildShelterUpdateFields(shelter.shelterType, input.data);

      await ctx.dbAdmin
        .update(shelters)
        .set(updates)
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)));

      // TODO: Sync shelter owner's contact properties when analytics service migrated
    }),

  /** Port from admin/shelters/actions.ts — adminDeleteShelter */
  adminDeleteShelter: adminProcedure.input(z.object({ shelterId: z.string() })).mutation(async ({ input, ctx }) => {
    // Fetch shelter to get owner and type for fee cleanup
    const [shelter] = await ctx.dbAdmin
      .select({
        id: shelters.id,
        ownerUserId: shelters.ownerUserId,
        shelterType: shelters.shelterType,
      })
      .from(shelters)
      .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)))
      .limit(1);

    if (!shelter) {
      throw new NotFoundError("Shelter", input.shelterId);
    }

    // Clean up RV/trailer addon fee assignment for the owner
    if (isRvType(shelter.shelterType) && shelter.ownerUserId) {
      await ctx.dbAdmin
        .delete(feeAssignments)
        .where(
          and(
            eq(feeAssignments.userId, shelter.ownerUserId),
            eq(feeAssignments.feeType, "addon"),
            eq(feeAssignments.year, new Date().getFullYear()),
            eq(feeAssignments.orgId, ctx.orgId),
          ),
        );
    }

    // Delete shelter (assignments cascade via FK)
    await ctx.dbAdmin.delete(shelters).where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)));
  }),

  // ---------------------------------------------------------------------------
  // Member actions
  // ---------------------------------------------------------------------------

  /** Port from member/shelter/actions.ts — createShelter */
  createShelter: protectedProcedure
    .input(
      z.object({
        shelter_type: z.string(),
        name: z.string(),
        max_occupants: z.number().default(1),
        rv_length_ft: z.number().nullish(),
        rv_amperage: z.number().nullish(),
        shelter_length_ft: z.number().nullish(),
        shelter_width_ft: z.number().nullish(),
        shelter_height_ft: z.number().nullish(),
        needs_power: z.boolean().default(false),
        needs_pumping: z.boolean().default(false),
        shelter_description: z.string().nullish(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const year = new Date().getFullYear();

      // Check if user already owns a shelter this year
      const [existingShelter] = await ctx.dbAdmin
        .select({ id: shelters.id })
        .from(shelters)
        .where(and(eq(shelters.ownerUserId, userId), eq(shelters.year, year), eq(shelters.orgId, ctx.orgId)))
        .limit(1);

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this year");
      }

      // Create shelter
      const [shelter] = await ctx.dbAdmin
        .insert(shelters)
        .values({
          ownerUserId: userId,
          name: input.name,
          shelterType: input.shelter_type,
          rvLengthFt: input.rv_length_ft ?? null,
          rvAmperage: input.rv_amperage ?? null,
          shelterLengthFt: input.shelter_length_ft != null ? String(input.shelter_length_ft) : null,
          shelterWidthFt: input.shelter_width_ft != null ? String(input.shelter_width_ft) : null,
          shelterHeightFt: input.shelter_height_ft != null ? String(input.shelter_height_ft) : null,
          needsPower: input.needs_power,
          needsPumping: input.needs_pumping,
          shelterDescription: input.shelter_description || null,
          maxOccupants: input.max_occupants,
          year,
          orgId: ctx.orgId,
        })
        .returning();

      if (!shelter) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to create shelter" });
      }

      // Create owner assignment
      await ctx.dbAdmin.insert(shelterAssignments).values({
        shelterId: shelter.id,
        userId,
        isOwner: true,
        status: "confirmed",
        orgId: ctx.orgId,
      });

      // TODO: Recalculate fees if RV/trailer — fee calculation service not yet migrated
      // if (isRvType(input.shelter_type) && input.rv_amperage) {
      //   const fees = await calculateMemberFees(userId, input.shelter_type, input.rv_amperage, null);
      //   await updateMemberFees(userId, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
      // }

      // TODO: Notify admins via push notification service when migrated

      return { shelterId: shelter.id };
    }),

  /** Port from member/shelter/actions.ts — joinShelter */
  joinShelter: protectedProcedure.input(z.object({ shelterId: z.string() })).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    // Check shelter exists and get capacity
    const [shelter] = await ctx.dbAdmin
      .select({ id: shelters.id, maxOccupants: shelters.maxOccupants })
      .from(shelters)
      .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)))
      .limit(1);

    if (!shelter) {
      throw new NotFoundError("Shelter", input.shelterId);
    }

    // Count current occupants
    const [countResult] = await ctx.dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.shelterId, input.shelterId), eq(shelterAssignments.orgId, ctx.orgId)));

    const currentOccupants = countResult?.count || 0;
    const maxOccupants = shelter.maxOccupants ?? 1;
    if (currentOccupants >= maxOccupants) {
      throw new ConflictError("Shelter is at capacity");
    }

    // Check if already assigned
    const [existing] = await ctx.dbAdmin
      .select({ id: shelterAssignments.id })
      .from(shelterAssignments)
      .where(
        and(
          eq(shelterAssignments.shelterId, input.shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, ctx.orgId),
        ),
      )
      .limit(1);

    if (existing) {
      throw new ConflictError("Already assigned to this shelter");
    }

    await ctx.dbAdmin.insert(shelterAssignments).values({
      shelterId: input.shelterId,
      userId,
      isOwner: false,
      status: "pending",
      orgId: ctx.orgId,
    });
  }),

  /** Port from member/shelter/actions.ts — leaveShelter */
  leaveShelter: protectedProcedure.input(z.object({ assignmentId: z.string() })).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    // Check assignment belongs to user and isn't owner
    const [assignment] = await ctx.dbAdmin
      .select({ id: shelterAssignments.id, isOwner: shelterAssignments.isOwner })
      .from(shelterAssignments)
      .where(
        and(
          eq(shelterAssignments.id, input.assignmentId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, ctx.orgId),
        ),
      )
      .limit(1);

    if (!assignment) {
      throw new NotFoundError("Assignment", input.assignmentId);
    }
    if (assignment.isOwner) {
      throw new ConflictError("Owners cannot leave their shelter");
    }

    await ctx.dbAdmin
      .delete(shelterAssignments)
      .where(and(eq(shelterAssignments.id, input.assignmentId), eq(shelterAssignments.orgId, ctx.orgId)));
  }),

  /** Port from member/shelter/actions.ts — inviteToShelter */
  inviteToShelter: protectedProcedure
    .input(z.object({ shelterId: z.string(), inviteeUserId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Verify caller owns this shelter
      const [shelter] = await ctx.dbAdmin
        .select({
          id: shelters.id,
          ownerUserId: shelters.ownerUserId,
          maxOccupants: shelters.maxOccupants,
        })
        .from(shelters)
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)))
        .limit(1);

      if (!shelter) {
        throw new NotFoundError("Shelter", input.shelterId);
      }
      if (shelter.ownerUserId !== userId) {
        throw new ConflictError("Only the shelter owner can send invitations");
      }

      // Check capacity
      const [countResult] = await ctx.dbAdmin
        .select({ count: sql<number>`count(*)::int` })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.shelterId, input.shelterId), eq(shelterAssignments.orgId, ctx.orgId)));

      const currentOccupants = countResult?.count || 0;
      if (currentOccupants >= (shelter.maxOccupants ?? 1)) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check if invitee is already assigned or invited
      const [existing] = await ctx.dbAdmin
        .select({ id: shelterAssignments.id, status: shelterAssignments.status })
        .from(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.shelterId, input.shelterId),
            eq(shelterAssignments.userId, input.inviteeUserId),
            eq(shelterAssignments.orgId, ctx.orgId),
          ),
        )
        .limit(1);

      if (existing) {
        throw new ConflictError(existing.status === "invited" ? "Already invited" : "Already assigned to this shelter");
      }

      await ctx.dbAdmin.insert(shelterAssignments).values({
        shelterId: input.shelterId,
        userId: input.inviteeUserId,
        isOwner: false,
        status: "invited",
        invitedBy: userId,
        orgId: ctx.orgId,
      });

      // TODO: Send invitation email/push notification when notification service migrated
    }),

  /** Port from member/shelter/actions.ts — respondToInvite */
  respondToInvite: protectedProcedure
    .input(z.object({ assignmentId: z.string(), accept: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Verify assignment belongs to user and is an invitation
      const [assignment] = await ctx.dbAdmin
        .select({ id: shelterAssignments.id, status: shelterAssignments.status })
        .from(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.id, input.assignmentId),
            eq(shelterAssignments.userId, userId),
            eq(shelterAssignments.orgId, ctx.orgId),
          ),
        )
        .limit(1);

      if (!assignment) {
        throw new NotFoundError("Invitation", input.assignmentId);
      }
      if (assignment.status !== "invited") {
        throw new ConflictError("This is not a pending invitation");
      }

      if (input.accept) {
        await ctx.dbAdmin
          .update(shelterAssignments)
          .set({ status: "confirmed" })
          .where(and(eq(shelterAssignments.id, input.assignmentId), eq(shelterAssignments.orgId, ctx.orgId)));
      } else {
        // Decline = delete the assignment
        await ctx.dbAdmin
          .delete(shelterAssignments)
          .where(and(eq(shelterAssignments.id, input.assignmentId), eq(shelterAssignments.orgId, ctx.orgId)));
      }
    }),

  /** Port from member/shelter/actions.ts — updateShelter (member) */
  memberUpdateShelter: protectedProcedure
    .input(z.object({ shelterId: z.string(), data: shelterUpdateDataSchema }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Verify user owns this shelter
      const [shelter] = await ctx.dbAdmin
        .select({
          id: shelters.id,
          ownerUserId: shelters.ownerUserId,
          shelterType: shelters.shelterType,
        })
        .from(shelters)
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)))
        .limit(1);

      if (!shelter) {
        throw new NotFoundError("Shelter", input.shelterId);
      }
      if (shelter.ownerUserId !== userId) {
        throw new ConflictError("You can only edit your own shelter");
      }

      const updates = buildShelterUpdateFields(shelter.shelterType, input.data);

      await ctx.dbAdmin
        .update(shelters)
        .set(updates)
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)));

      // TODO: Recalculate RV fees if amperage changed — fee calculation service not yet migrated
      // TODO: Notify admins via push notification service when migrated
    }),

  /** Port from member/shelter/actions.ts — deleteShelter */
  deleteShelter: protectedProcedure.input(z.object({ shelterId: z.string() })).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    // Verify user owns this shelter
    const [shelter] = await ctx.dbAdmin
      .select({
        id: shelters.id,
        ownerUserId: shelters.ownerUserId,
        shelterType: shelters.shelterType,
        name: shelters.name,
      })
      .from(shelters)
      .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)))
      .limit(1);

    if (!shelter) {
      throw new NotFoundError("Shelter", input.shelterId);
    }
    if (shelter.ownerUserId !== userId) {
      throw new ConflictError("You can only delete your own shelter");
    }

    // Clean up RV/trailer addon fee assignment
    if (isRvType(shelter.shelterType)) {
      await ctx.dbAdmin
        .delete(feeAssignments)
        .where(
          and(
            eq(feeAssignments.userId, userId),
            eq(feeAssignments.feeType, "addon"),
            eq(feeAssignments.year, new Date().getFullYear()),
            eq(feeAssignments.orgId, ctx.orgId),
          ),
        );
    }

    // Delete shelter (assignments cascade via FK)
    await ctx.dbAdmin.delete(shelters).where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, ctx.orgId)));

    // TODO: Notify admins via push notification service when migrated
  }),
});
