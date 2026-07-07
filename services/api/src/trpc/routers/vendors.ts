import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { vendorPayments, vendorQuotes, vendors } from "../../../../../packages/db/src/schema/schema";
import { protectedProcedure, router } from "../trpc";

/**
 * Vendors router — vendor management, payments, and quotes.
 *
 * Source: src/app/(app)/(portal)/admin/vendors/actions.ts
 */
export const vendorsRouter = router({
  /** Port from admin/vendors/actions.ts — createVendor */
  createVendor: protectedProcedure
    .input(
      z.object({
        name: z.string(),
        contactName: z.string().nullable().optional(),
        contactEmail: z.string().nullable().optional(),
        contactPhone: z.string().nullable().optional(),
        serviceType: z.string(),
        contractUrl: z.string().nullable().optional(),
        notes: z.string().nullable().optional(),
        vendorType: z.string().optional(),
        website: z.string().nullable().optional(),
        onPlayaAddress: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      await ctx.dbAdmin.insert(vendors).values({
        name: input.name,
        contactName: input.contactName || null,
        contactEmail: input.contactEmail || null,
        contactPhone: input.contactPhone || null,
        serviceType: input.serviceType as typeof vendors.$inferInsert.serviceType,
        contractUrl: input.contractUrl || null,
        notes: input.notes || null,
        vendorType: input.vendorType || "contractor",
        website: input.website || null,
        onPlayaAddress: input.onPlayaAddress || null,
        year,
        orgId: ctx.orgId,
      });
    }),

  /** Port from admin/vendors/actions.ts — updateVendor */
  updateVendor: protectedProcedure
    .input(
      z.object({
        vendorId: z.string(),
        name: z.string(),
        contactName: z.string().nullable().optional(),
        contactEmail: z.string().nullable().optional(),
        contactPhone: z.string().nullable().optional(),
        serviceType: z.string(),
        contractUrl: z.string().nullable().optional(),
        notes: z.string().nullable().optional(),
        vendorType: z.string().optional(),
        website: z.string().nullable().optional(),
        onPlayaAddress: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(vendors)
        .set({
          name: input.name,
          contactName: input.contactName || null,
          contactEmail: input.contactEmail || null,
          contactPhone: input.contactPhone || null,
          serviceType: input.serviceType as typeof vendors.$inferInsert.serviceType,
          contractUrl: input.contractUrl || null,
          notes: input.notes || null,
          vendorType: input.vendorType || "contractor",
          website: input.website || null,
          onPlayaAddress: input.onPlayaAddress || null,
        })
        .where(and(eq(vendors.id, input.vendorId), eq(vendors.orgId, ctx.orgId)));
    }),

  /** Port from admin/vendors/actions.ts — deleteVendor */
  deleteVendor: protectedProcedure.input(z.object({ vendorId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin.delete(vendors).where(and(eq(vendors.id, input.vendorId), eq(vendors.orgId, ctx.orgId)));
  }),

  /** Port from admin/vendors/actions.ts — createPayment */
  createPayment: protectedProcedure
    .input(
      z.object({
        vendorId: z.string(),
        amount: z.number(),
        description: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(vendorPayments).values({
        vendorId: input.vendorId,
        amount: input.amount.toString(),
        description: input.description || null,
        dueDate: input.dueDate || null,
        status: "pending",
        orgId: ctx.orgId,
      });
    }),

  /** Port from admin/vendors/actions.ts — updatePayment */
  updatePayment: protectedProcedure
    .input(
      z.object({
        paymentId: z.string(),
        amount: z.number(),
        description: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(vendorPayments)
        .set({
          amount: input.amount.toString(),
          description: input.description || null,
          dueDate: input.dueDate || null,
        })
        .where(and(eq(vendorPayments.id, input.paymentId), eq(vendorPayments.orgId, ctx.orgId)));
    }),

  /** Port from admin/vendors/actions.ts — updatePaymentStatus */
  updatePaymentStatus: protectedProcedure
    .input(
      z.object({
        paymentId: z.string(),
        status: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const setData: Record<string, unknown> = { status: input.status };
      if (input.status === "paid") {
        setData.paidDate = new Date().toISOString().split("T")[0];
      }

      await ctx.dbAdmin
        .update(vendorPayments)
        .set(setData)
        .where(and(eq(vendorPayments.id, input.paymentId), eq(vendorPayments.orgId, ctx.orgId)));
    }),

  /** Port from admin/vendors/actions.ts — upsertVendorQuote */
  upsertVendorQuote: protectedProcedure
    .input(
      z.object({
        vendorId: z.string(),
        year: z.number(),
        quoteAmount: z.number().nullable().optional(),
        priorYearAmount: z.number().nullable().optional(),
        deadline: z.string().nullable().optional(),
        estimateReceived: z.boolean().optional(),
        emailSentAt: z.string().nullable().optional(),
        notes: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .insert(vendorQuotes)
        .values({
          vendorId: input.vendorId,
          year: input.year,
          quoteAmount: input.quoteAmount != null ? input.quoteAmount.toString() : null,
          priorYearAmount: input.priorYearAmount != null ? input.priorYearAmount.toString() : null,
          deadline: input.deadline || null,
          estimateReceived: input.estimateReceived ?? false,
          emailSentAt: input.emailSentAt || null,
          notes: input.notes || null,
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [vendorQuotes.vendorId, vendorQuotes.year],
          set: {
            quoteAmount: input.quoteAmount != null ? input.quoteAmount.toString() : null,
            priorYearAmount: input.priorYearAmount != null ? input.priorYearAmount.toString() : null,
            deadline: input.deadline || null,
            estimateReceived: input.estimateReceived ?? false,
            emailSentAt: input.emailSentAt || null,
            notes: input.notes || null,
          },
        });
    }),
});
