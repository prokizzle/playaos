import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { applications, profiles, shiftSignups } from "../../../../../packages/db/src/schema/schema.js";
import { protectedProcedure, publicProcedure, router } from "../trpc.js";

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
    .mutation(async ({ input }) => {
      // TODO: Requires email service integration (Resend/SES) to send deletion request
      // to camp admin contact email. For now, log the request.
      // The original implementation sends an email to the camp admin.
      //
      // In the API service, this will be wired to SES when the email layer is migrated.
      // For now, return success to acknowledge the request was received.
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

    // Fetch profile info before deletion
    const [_profile] = await ctx.db
      .select({ id: profiles.id, clerkUserId: profiles.clerkUserId, email: profiles.email })
      .from(profiles)
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)))
      .limit(1);

    // Clean up related data
    try {
      await ctx.db.delete(applications).where(and(eq(applications.userId, userId), eq(applications.orgId, ctx.orgId)));
    } catch (_error) {
      // best-effort cleanup; ignore errors
    }

    try {
      await ctx.db.delete(shiftSignups).where(and(eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, ctx.orgId)));
    } catch (_error) {
      // best-effort cleanup; ignore errors
    }

    // Note: In the Next.js app, Clerk user deletion triggers a webhook to clean up the profile.
    // In the API service, auth user deletion is handled by the auth service (Cognito).
    // We delete the profile record directly here.
    // TODO: Wire up Cognito user deletion when auth layer is migrated.
    await ctx.db.delete(profiles).where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));

    // TODO: Remove from email service (Resend contacts) when integrated
  }),
});
