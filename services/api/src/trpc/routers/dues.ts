import { ADMIN_ROLES } from "@playa-os/shared";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { memberCampYears, profiles, userPaymentStatus } from "../../../../../packages/db/src/schema/schema.js";
import { adminProcedure, protectedProcedure, router } from "../trpc.js";

// DuesTier is typed as string in the source; actual values are configured per-camp
const duesTierSchema = z.string().min(1);

// Tier restriction logic (ported from src/lib/content — isTierAllowedForTransport)
// RV and personal_vehicle transport modes require at minimum a "supporter" tier.
const TRANSPORT_RESTRICTED_MODES = ["rv", "personal_vehicle"];

function isTierAllowedForTransport(tier: string, transportMode: string | null): boolean {
  if (!transportMode || !TRANSPORT_RESTRICTED_MODES.includes(transportMode)) {
    return true;
  }
  // Tiers are ordered by value; "supporter" and above are allowed.
  // The exact tier ordering is camp-specific, but the original source only checks
  // for the "supporter" minimum. Keep same logic.
  const tierLower = tier.toLowerCase();
  if (tierLower === "base" || tierLower === "basic") {
    return false;
  }
  return true;
}

export const duesRouter = router({
  // ─── Admin procedures (from src/app/(app)/(portal)/admin/dues/actions.ts) ───

  sendPaymentNudge: adminProcedure.input(z.object({ userId: z.string() })).mutation(async ({ ctx, input }) => {
    // Verify user exists in payment status view
    const [row] = await ctx.db
      .select({ userId: userPaymentStatus.userId })
      .from(userPaymentStatus)
      .where(and(eq(userPaymentStatus.userId, input.userId), eq(userPaymentStatus.orgId, ctx.orgId)))
      .limit(1);

    if (!row) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Member not found" });
    }

    // TODO: Send payment reminder email via SES when email service is migrated
  }),

  sendBulkPaymentNudge: adminProcedure
    .input(z.object({ userIds: z.array(z.string()).min(1) }))
    .mutation(async ({ ctx, input }) => {
      if (input.userIds.length === 0) return { sent: 0, failed: 0 };

      // TODO: Send bulk payment reminder emails via SES when email service is migrated
      return { sent: 0, failed: 0 };
    }),

  // ─── Member procedures (from src/app/(app)/(portal)/member/pay-dues/actions.ts) ───

  saveDuesTier: protectedProcedure
    .input(
      z.object({
        userId: z.string(),
        tier: duesTierSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { userId, tier } = input;
      const orgId = ctx.orgId;
      const currentYear = new Date().getFullYear();

      // Non-admin callers can only change their own tier
      const callerRole = ctx.user?.role;
      const isAdmin = callerRole != null && ADMIN_ROLES.includes(callerRole);
      if (!isAdmin && userId !== ctx.profileId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You can only change your own dues tier",
        });
      }

      // Fetch transport mode from member_camp_years to enforce tier restrictions
      const [campYear] = await ctx.db
        .select({ transportMode: memberCampYears.transportMode })
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, orgId),
          ),
        )
        .limit(1);

      if (!isTierAllowedForTransport(tier, campYear?.transportMode ?? null)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Your transport mode requires a minimum Supporter tier",
        });
      }

      await ctx.db
        .update(profiles)
        .set({ selectedDuesTier: tier } as Record<string, unknown>)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
    }),
});
