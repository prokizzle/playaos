import { availabilityOverrides, interviewerAvailability, interviewers } from "@playa-os/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { NotFoundError } from "../../lib/errors";
import type { TRPCContext } from "../context";
import { protectedProcedure, router } from "../trpc";

// Interviewers self-manage their own schedule: interviewers.userId is a FK to
// profiles.id, so ownership is (interviewer.userId === ctx.profileId). This
// mirrors the source server action (admin/settings/scheduling/actions.ts); the
// original tRPC port only scoped to the org and dropped the per-user check,
// which let any member modify any interviewer's availability in their org
// (security regression, PLA-916).
async function assertOwnsInterviewer(
  ctx: { dbAdmin: TRPCContext["dbAdmin"]; orgId: string; profileId: string | null },
  interviewerId: string,
): Promise<void> {
  // Fail fast on a missing profile — it's an auth-context failure (UNAUTHORIZED),
  // not an ownership denial, and avoids a pointless DB round-trip.
  if (!ctx.profileId) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
  }

  const [interviewer] = await ctx.dbAdmin
    .select({ userId: interviewers.userId })
    .from(interviewers)
    .where(and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, ctx.orgId)))
    .limit(1);

  if (!interviewer) {
    throw new NotFoundError("Interviewer", interviewerId);
  }
  if (interviewer.userId !== ctx.profileId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You can only modify your own interviewer schedule" });
  }
}

// ---------------------------------------------------------------------------
// settings.scheduling
// Source: src/app/(app)/(portal)/admin/settings/scheduling/actions.ts
// ---------------------------------------------------------------------------
export const schedulingRouter = router({
  updateAvailability: protectedProcedure
    .input(
      z.object({
        interviewerId: z.string(),
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string(),
        endTime: z.string(),
        timezone: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await assertOwnsInterviewer(ctx, input.interviewerId);

      const [row] = await ctx.dbAdmin
        .insert(interviewerAvailability)
        .values({
          interviewerId: input.interviewerId,
          dayOfWeek: input.dayOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone,
          orgId: ctx.orgId,
        })
        .returning();

      return {
        id: row.id,
        day_of_week: row.dayOfWeek,
        start_time: row.startTime,
        end_time: row.endTime,
        timezone: row.timezone,
      };
    }),

  deleteAvailability: protectedProcedure
    .input(z.object({ availabilityId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      if (!ctx.profileId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }
      // Verify availability exists in this org, then verify the current user owns
      // the interviewer it belongs to.
      const [availability] = await ctx.dbAdmin
        .select({ id: interviewerAvailability.id, interviewerId: interviewerAvailability.interviewerId })
        .from(interviewerAvailability)
        .where(and(eq(interviewerAvailability.id, input.availabilityId), eq(interviewerAvailability.orgId, ctx.orgId)))
        .limit(1);

      if (!availability) {
        throw new NotFoundError("Availability", input.availabilityId);
      }
      await assertOwnsInterviewer(ctx, availability.interviewerId);

      await ctx.dbAdmin
        .delete(interviewerAvailability)
        .where(and(eq(interviewerAvailability.id, input.availabilityId), eq(interviewerAvailability.orgId, ctx.orgId)));
    }),

  addOverride: protectedProcedure
    .input(
      z.object({
        interviewerId: z.string(),
        overrideDate: z.string(),
        overrideType: z.enum(["block", "available"]),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await assertOwnsInterviewer(ctx, input.interviewerId);

      const [row] = await ctx.dbAdmin
        .insert(availabilityOverrides)
        .values({
          interviewerId: input.interviewerId,
          overrideDate: input.overrideDate,
          overrideType: input.overrideType,
          startTime: input.startTime,
          endTime: input.endTime,
          orgId: ctx.orgId,
        })
        .returning();

      return {
        id: row.id,
        override_date: row.overrideDate,
        override_type: row.overrideType,
        start_time: row.startTime,
        end_time: row.endTime,
        reason: row.reason,
      };
    }),

  deleteOverride: protectedProcedure.input(z.object({ overrideId: z.string() })).mutation(async ({ input, ctx }) => {
    if (!ctx.profileId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }
    // Verify override exists in this org, then verify the current user owns the
    // interviewer it belongs to.
    const [override] = await ctx.dbAdmin
      .select({ id: availabilityOverrides.id, interviewerId: availabilityOverrides.interviewerId })
      .from(availabilityOverrides)
      .where(and(eq(availabilityOverrides.id, input.overrideId), eq(availabilityOverrides.orgId, ctx.orgId)))
      .limit(1);

    if (!override) {
      throw new NotFoundError("Override", input.overrideId);
    }
    await assertOwnsInterviewer(ctx, override.interviewerId);

    await ctx.dbAdmin
      .delete(availabilityOverrides)
      .where(and(eq(availabilityOverrides.id, input.overrideId), eq(availabilityOverrides.orgId, ctx.orgId)));
  }),

  updateSchedulingType: protectedProcedure
    .input(
      z.object({
        schedulingType: z.enum(["google", "external", "manual"]),
        externalUrl: z.string().url().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Validate external URL if provided
      if (input.schedulingType === "external" && input.externalUrl) {
        try {
          new URL(input.externalUrl);
        } catch {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid URL format" });
        }
      }

      // interviewers.userId is a FK to profiles.id, so it must be the profile id —
      // never ctx.user.sub (a Supabase auth id), which would violate the FK.
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const [data] = await ctx.dbAdmin
        .insert(interviewers)
        .values({
          userId,
          schedulingType: input.schedulingType,
          externalSchedulingUrl: input.schedulingType === "external" ? (input.externalUrl ?? null) : null,
          isActive: true,
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [interviewers.userId],
          set: {
            schedulingType: input.schedulingType,
            externalSchedulingUrl: input.schedulingType === "external" ? (input.externalUrl ?? null) : null,
            isActive: true,
            updatedAt: new Date().toISOString(),
          },
        })
        .returning();

      return data;
    }),
});
