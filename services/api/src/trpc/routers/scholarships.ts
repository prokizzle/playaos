import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { discountCodes, scholarships } from "../../../../../packages/db/src/schema/schema.js";
import { ConflictError, NotFoundError } from "../../lib/errors.js";
import { protectedProcedure, router } from "../trpc.js";

// ── Scholarship status state machine (ported from src/lib/contracts/index.ts) ──

const SCHOLARSHIP_STATUSES = ["assigned", "used", "expired"] as const;
type ScholarshipStatus = (typeof SCHOLARSHIP_STATUSES)[number];

const SCHOLARSHIP_TRANSITIONS: Record<ScholarshipStatus, ScholarshipStatus[]> = {
  assigned: ["used", "expired"],
  used: [],
  expired: ["assigned"],
};

function assertValidScholarshipTransition(from: string, to: string): void {
  const allowed = SCHOLARSHIP_TRANSITIONS[from as ScholarshipStatus];
  if (!allowed?.includes(to as ScholarshipStatus)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid scholarship status transition: ${from} -> ${to}. Allowed: [${allowed?.join(", ") || "none"}]`,
    });
  }
}

const scholarshipStatusSchema = z.enum(["assigned", "used", "expired"]);

/**
 * Scholarships router — scholarship management for admin.
 *
 * Source: src/app/(app)/(portal)/admin/scholarships/actions.ts
 */
export const scholarshipsRouter = router({
  /** Port from scholarships/actions.ts — createScholarship */
  create: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        promoCode: z.string(),
        discountAmount: z.number().positive(),
        reason: z.string().optional(),
        year: z.number().int().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const year = input.year || new Date().getFullYear();
      const code = input.promoCode.toUpperCase();

      // 1. Create the discount_code entry first
      let discountCode: { id: string };
      try {
        const [result] = await ctx.db
          .insert(discountCodes)
          .values({
            code,
            description: "Scholarship discount",
            discountType: "fixed",
            discountValue: input.discountAmount.toString(),
            appliesTo: ["base_dues"],
            maxUses: 1,
            currentUses: 0,
            year,
            isActive: true,
            orgId: ctx.orgId,
          })
          .returning({ id: discountCodes.id });

        if (!result) throw new Error("Failed to create discount code");
        discountCode = result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("23505") || message.includes("duplicate") || message.includes("unique")) {
          throw new ConflictError(`Promo code "${code}" already exists`);
        }
        throw err;
      }

      // 2. Create the scholarship linked to the discount code
      const [scholarship] = await ctx.db
        .insert(scholarships)
        .values({
          userId: input.userId,
          promoCode: code,
          discountAmount: input.discountAmount.toString(),
          discountCodeId: discountCode.id,
          reason: input.reason || null,
          year,
          status: "assigned",
          orgId: ctx.orgId,
        })
        .returning();

      if (!scholarship) throw new NotFoundError("scholarship");

      return scholarship;
    }),

  /** Port from scholarships/actions.ts — createScholarshipFromForm (delegates to create) */
  createFromForm: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        promoCode: z.string(),
        discountAmount: z.number().positive(),
        reason: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const year = new Date().getFullYear();
      const code = input.promoCode.toUpperCase();

      let discountCode: { id: string };
      try {
        const [result] = await ctx.db
          .insert(discountCodes)
          .values({
            code,
            description: "Scholarship discount",
            discountType: "fixed",
            discountValue: input.discountAmount.toString(),
            appliesTo: ["base_dues"],
            maxUses: 1,
            currentUses: 0,
            year,
            isActive: true,
            orgId: ctx.orgId,
          })
          .returning({ id: discountCodes.id });

        if (!result) throw new Error("Failed to create discount code");
        discountCode = result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("23505") || message.includes("duplicate") || message.includes("unique")) {
          throw new ConflictError(`Promo code "${code}" already exists`);
        }
        throw err;
      }

      await ctx.db.insert(scholarships).values({
        userId: input.userId,
        promoCode: code,
        discountAmount: input.discountAmount.toString(),
        discountCodeId: discountCode.id,
        reason: input.reason || null,
        year,
        status: "assigned",
        orgId: ctx.orgId,
      });
    }),

  /** Port from scholarships/actions.ts — updateScholarshipStatus */
  updateStatus: protectedProcedure
    .input(
      z.object({
        scholarshipId: z.string(),
        status: scholarshipStatusSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch existing scholarship
      const [existing] = await ctx.db
        .select({
          id: scholarships.id,
          userId: scholarships.userId,
          year: scholarships.year,
          discountCodeId: scholarships.discountCodeId,
          status: scholarships.status,
        })
        .from(scholarships)
        .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)))
        .limit(1);

      if (!existing) throw new NotFoundError("scholarship", input.scholarshipId);

      assertValidScholarshipTransition(existing.status, input.status);

      const usedAt = input.status === "used" ? new Date().toISOString() : null;

      const [scholarship] = await ctx.db
        .update(scholarships)
        .set({ status: input.status, usedAt })
        .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)))
        .returning();

      if (!scholarship) throw new NotFoundError("scholarship", input.scholarshipId);

      // Sync linked discount_code lifecycle
      if (existing.discountCodeId) {
        if (input.status === "expired") {
          await ctx.db
            .update(discountCodes)
            .set({ isActive: false })
            .where(eq(discountCodes.id, existing.discountCodeId));
        } else if (input.status === "assigned") {
          await ctx.db
            .update(discountCodes)
            .set({ isActive: true })
            .where(eq(discountCodes.id, existing.discountCodeId));
        }
        // "used" sync requires more complex logic (discount application) — deferred to integration phase
      }

      return scholarship;
    }),

  /** Port from scholarships/actions.ts — markScholarshipExpired */
  markExpired: protectedProcedure.input(z.object({ scholarshipId: z.string() })).mutation(async ({ ctx, input }) => {
    const [existing] = await ctx.db
      .select({ id: scholarships.id, discountCodeId: scholarships.discountCodeId, status: scholarships.status })
      .from(scholarships)
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)))
      .limit(1);

    if (!existing) throw new NotFoundError("scholarship", input.scholarshipId);

    assertValidScholarshipTransition(existing.status, "expired");

    await ctx.db
      .update(scholarships)
      .set({ status: "expired" })
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)));

    if (existing.discountCodeId) {
      await ctx.db.update(discountCodes).set({ isActive: false }).where(eq(discountCodes.id, existing.discountCodeId));
    }
  }),

  /** Port from scholarships/actions.ts — markScholarshipUsed */
  markUsed: protectedProcedure.input(z.object({ scholarshipId: z.string() })).mutation(async ({ ctx, input }) => {
    const [existing] = await ctx.db
      .select({
        id: scholarships.id,
        userId: scholarships.userId,
        year: scholarships.year,
        discountCodeId: scholarships.discountCodeId,
        status: scholarships.status,
      })
      .from(scholarships)
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)))
      .limit(1);

    if (!existing) throw new NotFoundError("scholarship", input.scholarshipId);

    assertValidScholarshipTransition(existing.status, "used");

    await ctx.db
      .update(scholarships)
      .set({ status: "used", usedAt: new Date().toISOString() })
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)));

    // TODO: Sync discount code usage (requires syncDiscountCodeUsage helper)
  }),

  /** Port from scholarships/actions.ts — deleteScholarship */
  delete: protectedProcedure.input(z.object({ scholarshipId: z.string() })).mutation(async ({ ctx, input }) => {
    const [existing] = await ctx.db
      .select({ id: scholarships.id, discountCodeId: scholarships.discountCodeId })
      .from(scholarships)
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)))
      .limit(1);

    if (!existing) throw new NotFoundError("scholarship", input.scholarshipId);

    await ctx.db
      .delete(scholarships)
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)));

    // Deactivate linked discount code (don't delete — preserve audit trail)
    if (existing.discountCodeId) {
      await ctx.db.update(discountCodes).set({ isActive: false }).where(eq(discountCodes.id, existing.discountCodeId));
    }
  }),

  /** Port from scholarships/actions.ts — deleteScholarshipFromForm (delegates to delete logic) */
  deleteFromForm: protectedProcedure.input(z.object({ scholarshipId: z.string() })).mutation(async ({ ctx, input }) => {
    const [existing] = await ctx.db
      .select({ id: scholarships.id, discountCodeId: scholarships.discountCodeId })
      .from(scholarships)
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)))
      .limit(1);

    if (!existing) throw new NotFoundError("scholarship", input.scholarshipId);

    await ctx.db
      .delete(scholarships)
      .where(and(eq(scholarships.id, input.scholarshipId), eq(scholarships.orgId, ctx.orgId)));

    if (existing.discountCodeId) {
      await ctx.db.update(discountCodes).set({ isActive: false }).where(eq(discountCodes.id, existing.discountCodeId));
    }
  }),

  /** Port from scholarships/actions.ts — getScholarshipStats */
  getStats: protectedProcedure
    .input(z.object({ year: z.number().int().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const targetYear = input?.year || new Date().getFullYear();

      const scholarshipRows = await ctx.db
        .select({
          id: scholarships.id,
          status: scholarships.status,
          discountAmount: scholarships.discountAmount,
        })
        .from(scholarships)
        .where(and(eq(scholarships.year, targetYear), eq(scholarships.orgId, ctx.orgId)));

      return {
        totalAssigned: scholarshipRows.filter((s) => s.status === "assigned").length,
        totalUsed: scholarshipRows.filter((s) => s.status === "used").length,
        totalExpired: scholarshipRows.filter((s) => s.status === "expired").length,
        totalAmount: scholarshipRows.reduce((sum, s) => sum + Number(s.discountAmount), 0),
        usedAmount: scholarshipRows
          .filter((s) => s.status === "used")
          .reduce((sum, s) => sum + Number(s.discountAmount), 0),
      };
    }),
});
