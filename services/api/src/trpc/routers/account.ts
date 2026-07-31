import { applications, profiles, shiftSignups } from "@playa-os/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { skippedSideEffectOnFrozenTrpc } from "../not-implemented";
import { protectedProcedure, publicProcedure, router } from "../trpc";

/**
 * Account router — account deletion (self-service and public request).
 *
 * Sources:
 *   - src/app/(app)/(public)/delete-account/actions.ts
 *   - src/app/(app)/(public)/account/delete/actions.ts
 */

export const accountRouter = router({
  /** Port from (public)/delete-account/actions.ts — submitDeleteRequest */
  submitDeleteRequest: publicProcedure
    .input(
      z.object({
        name: z.string().min(1),
        email: z.string().email(),
        reason: z.string().optional(),
      }),
    )
    .mutation(async () => {
      skippedSideEffectOnFrozenTrpc("account-deletion-email");
      return {
        message: "Deletion request received. It will be processed within 30 days.",
      };
    }),

  /** Port from (public)/account/delete/actions.ts — deleteAccountAction */
  deleteAccount: protectedProcedure.mutation(async ({ ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    // Clean up related data
    try {
      await ctx.dbAdmin
        .delete(applications)
        .where(and(eq(applications.userId, userId), eq(applications.orgId, ctx.orgId)));
    } catch (_error) {
      // best-effort cleanup; ignore errors
    }

    try {
      await ctx.dbAdmin
        .delete(shiftSignups)
        .where(and(eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, ctx.orgId)));
    } catch (_error) {
      // best-effort cleanup; ignore errors
    }

    // Auth user deletion is handled by the auth service; the API removes profile-scoped data.
    await ctx.dbAdmin.delete(profiles).where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));

    skippedSideEffectOnFrozenTrpc("account-resend-contact-remove");
  }),
});
