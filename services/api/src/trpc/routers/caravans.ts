import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { caravans, caravanVehicles } from "../../../../../packages/db/src/schema/schema.js";
import { protectedProcedure, router } from "../trpc.js";

/**
 * Caravans router — caravan management for admin.
 *
 * Source: src/app/(app)/(portal)/admin/caravans/actions.ts
 */
export const caravansRouter = router({
  /** Port from src/app/(app)/(portal)/admin/caravans/actions.ts — createCaravan */
  createCaravan: protectedProcedure
    .input(
      z.object({
        name: z.string(),
        departureDate: z.string(),
        departureTime: z.string().optional(),
        meetingPoint: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(caravans).values({
        name: input.name,
        year: new Date().getFullYear(),
        departureDate: input.departureDate,
        departureTime: input.departureTime || null,
        meetingPoint: input.meetingPoint || null,
        notes: input.notes || null,
        createdBy: ctx.profileId,
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/caravans/actions.ts — updateCaravan */
  updateCaravan: protectedProcedure
    .input(
      z.object({
        caravanId: z.string(),
        name: z.string(),
        departureDate: z.string(),
        departureTime: z.string().optional(),
        meetingPoint: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .update(caravans)
        .set({
          name: input.name,
          departureDate: input.departureDate,
          departureTime: input.departureTime || null,
          meetingPoint: input.meetingPoint || null,
          notes: input.notes || null,
        })
        .where(and(eq(caravans.id, input.caravanId), eq(caravans.orgId, ctx.orgId)));
    }),

  /** Port from src/app/(app)/(portal)/admin/caravans/actions.ts — deleteCaravan */
  deleteCaravan: protectedProcedure.input(z.object({ caravanId: z.string() })).mutation(async ({ input, ctx }) => {
    // Soft delete: set isActive to false
    await ctx.db
      .update(caravans)
      .set({ isActive: false })
      .where(and(eq(caravans.id, input.caravanId), eq(caravans.orgId, ctx.orgId)));
  }),

  /** Port from src/app/(app)/(portal)/admin/caravans/actions.ts — addVehicleToCaravan */
  addVehicleToCaravan: protectedProcedure
    .input(z.object({ caravanId: z.string(), offerId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      // Get current max position
      const existing = await ctx.db
        .select({ position: caravanVehicles.position })
        .from(caravanVehicles)
        .where(and(eq(caravanVehicles.caravanId, input.caravanId), eq(caravanVehicles.orgId, ctx.orgId)))
        .orderBy(desc(caravanVehicles.position))
        .limit(1);

      const nextPosition = (existing[0]?.position ?? 0) + 1;

      await ctx.db.insert(caravanVehicles).values({
        caravanId: input.caravanId,
        rideshareOfferId: input.offerId,
        position: nextPosition,
        orgId: ctx.orgId,
      });
    }),

  /** Port from src/app/(app)/(portal)/admin/caravans/actions.ts — removeVehicleFromCaravan */
  removeVehicleFromCaravan: protectedProcedure
    .input(z.object({ vehicleId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .delete(caravanVehicles)
        .where(and(eq(caravanVehicles.id, input.vehicleId), eq(caravanVehicles.orgId, ctx.orgId)));
    }),

  /** Port from src/app/(app)/(portal)/admin/caravans/actions.ts — reorderVehicle */
  reorderVehicle: protectedProcedure
    .input(z.object({ vehicleId: z.string(), newPosition: z.number() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .update(caravanVehicles)
        .set({ position: input.newPosition })
        .where(and(eq(caravanVehicles.id, input.vehicleId), eq(caravanVehicles.orgId, ctx.orgId)));
    }),
});
