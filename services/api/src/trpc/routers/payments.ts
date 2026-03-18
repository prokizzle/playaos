import { TRPCError } from "@trpc/server";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";

import {
  discountsApplied,
  duesPayments,
  feeAssignments,
  feeTiers,
  payments,
  profiles,
  userPaymentStatus,
} from "../../../../../packages/db/src/schema/schema.js";
import { adminProcedure, router } from "../trpc.js";

export const paymentsRouter = router({
  // ─── From src/app/(app)/(portal)/admin/payments/actions.ts ───

  recordManualPayment: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        paidForUserId: z.string().nullable().optional(),
        amount: z.number().positive(),
        method: z.string(),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { userId: payerId, paidForUserId, amount, method, notes } = input;
      const orgId = ctx.orgId;

      // The recipient is either the explicit paid_for user or the payer themselves
      const recipientId = paidForUserId || payerId;

      // Record the payment (user_id = payer)
      const [payment] = await ctx.db
        .insert(payments)
        .values({
          userId: payerId,
          amount: amount.toString(),
          paymentMethod: method,
          paymentStatus: "succeeded",
          paymentDate: new Date().toISOString(),
          rawWebhookData: { manual: true, notes, paid_for_user_id: paidForUserId },
          orgId,
        })
        .returning({ id: payments.id });

      if (!payment) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to record payment" });
      }

      // If paying for someone else, create a dues_payment with paid_by tracking
      if (paidForUserId && paidForUserId !== payerId) {
        const currentYear = new Date().getFullYear();
        await ctx.db.insert(duesPayments).values({
          paymentId: payment.id,
          userId: paidForUserId,
          paidByUserId: payerId,
          description: notes || "Manual payment",
          itemType: "manual",
          price: amount.toString(),
          discount: "0",
          total: amount.toString(),
          quantity: 1,
          category: "base_dues",
          duesType: "base_dues",
          year: currentYear,
          orgId,
        });
      }

      // Check if recipient should be activated
      const [profile] = await ctx.db
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, recipientId), eq(profiles.orgId, ctx.orgId)))
        .limit(1);

      const paymentStatusRows = await ctx.db.execute<{ get_payment_status: string }>(
        sql`SELECT get_payment_status(${recipientId}::uuid, ${new Date().getFullYear()}::int) AS get_payment_status`,
      );
      const paymentStatusResult = paymentStatusRows.rows[0];

      if (profile?.status === "approved" && paymentStatusResult?.get_payment_status === "paid") {
        await ctx.db
          .update(profiles)
          .set({ status: "active", role: "member" })
          .where(and(eq(profiles.id, recipientId), eq(profiles.orgId, ctx.orgId)));
      }

      return { paymentId: payment.id };
    }),

  getSummary: adminProcedure.query(async ({ ctx }) => {
    // Get all payment statuses for the current year
    const data = await ctx.db.select().from(userPaymentStatus).where(eq(userPaymentStatus.orgId, ctx.orgId));

    if (!data) {
      return null;
    }

    // Aggregate the data
    return {
      totalUsers: data.length,
      totalOwed: data.reduce((sum, row) => sum + Number(row.amountOwed || 0), 0),
      totalPaid: data.reduce((sum, row) => sum + Number(row.amountPaid || 0), 0),
      totalBalance: data.reduce((sum, row) => sum + Number(row.balance || 0), 0),
      paidCount: data.filter((row) => row.paymentStatus === "paid").length,
      partialCount: data.filter((row) => row.paymentStatus === "partial").length,
      unpaidCount: data.filter((row) => row.paymentStatus === "unpaid").length,
    };
  }),

  assignFeeTier: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        feeTierId: z.string(),
        adminUserId: z.string(),
        feeType: z.enum(["base", "addon"]).default("base"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { userId, feeTierId, adminUserId, feeType } = input;
      const year = new Date().getFullYear();

      // Constraint: UNIQUE(user_id, fee_type, year)
      await ctx.db
        .insert(feeAssignments)
        .values({
          userId,
          year,
          feeTierId,
          feeType,
          assignedBy: adminUserId,
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
          set: {
            feeTierId,
            assignedBy: adminUserId,
          },
        });
    }),

  applyDiscount: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        discountCodeId: z.string(),
        adminUserId: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { userId, discountCodeId, adminUserId } = input;
      const year = new Date().getFullYear();

      try {
        await ctx.db.insert(discountsApplied).values({
          userId,
          year,
          discountCodeId,
          appliedBy: adminUserId,
          orgId: ctx.orgId,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message.includes("23505") || message.includes("duplicate") || message.includes("unique")) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This discount has already been applied",
          });
        }
        throw err;
      }
    }),

  exportForMonarch: adminProcedure
    .input(
      z
        .object({
          startDate: z.string().optional(),
          endDate: z.string().optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      // TODO: Role check — finance role enforcement should be handled at the gateway
      // or via a dedicated RBAC middleware when roles are migrated to Cognito claims.

      const year = new Date().getFullYear();

      // Default to current year if no dates provided
      const startDate = input?.startDate || `${year}-01-01`;
      const endDate = input?.endDate || new Date().toISOString().split("T")[0];

      // Get all payments with user details
      const paymentRows = await ctx.db
        .select({
          id: payments.id,
          userId: payments.userId,
          amount: payments.amount,
          paymentDate: payments.paymentDate,
          paymentMethod: payments.paymentMethod,
          profileName: profiles.name,
          profileEmail: profiles.email,
        })
        .from(payments)
        .leftJoin(profiles, eq(payments.userId, profiles.id))
        .where(
          and(
            eq(payments.orgId, ctx.orgId),
            eq(payments.paymentStatus, "succeeded"),
            gte(payments.paymentDate, startDate),
            lte(payments.paymentDate, endDate),
          ),
        )
        .orderBy(asc(payments.paymentDate));

      // Get fee assignments to determine category
      const feeAssignmentRows = await ctx.db
        .select({
          userId: feeAssignments.userId,
          tierName: feeTiers.name,
        })
        .from(feeAssignments)
        .leftJoin(feeTiers, eq(feeAssignments.feeTierId, feeTiers.id))
        .where(and(eq(feeAssignments.orgId, ctx.orgId), eq(feeAssignments.year, year)));

      const feeMap = new Map(feeAssignmentRows.map((fa) => [fa.userId, fa.tierName || "Camp Dues"]));

      // Build CSV
      const rows: string[] = ["Date,Merchant,Category,Amount"];

      for (const payment of paymentRows) {
        const date = payment.paymentDate ? new Date(payment.paymentDate).toISOString().split("T")[0] : "";
        const merchant = payment.profileName || payment.profileEmail || "Unknown Member";
        const category = (payment.userId && feeMap.get(payment.userId)) || "Camp Dues";
        const amount = (Number(payment.amount) || 0).toFixed(2);

        // Escape fields with commas or quotes
        const escapeCsv = (value: string) => {
          if (value.includes(",") || value.includes('"') || value.includes("\n")) {
            return `"${value.replace(/"/g, '""')}"`;
          }
          return value;
        };

        rows.push(`${date},${escapeCsv(merchant)},${escapeCsv(category)},${amount}`);
      }

      return rows.join("\n");
    }),
});
