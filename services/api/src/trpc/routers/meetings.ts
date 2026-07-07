import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { meetingDateOptions, meetingRsvps, meetings } from "../../../../../packages/db/src/schema/schema";
import { protectedProcedure, router } from "../trpc";

/**
 * Meetings router — admin meeting management and member RSVP.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/meetings/actions.ts
 *   - src/app/(app)/(portal)/member/meetings/actions.ts
 */
export const meetingsRouter = router({
  // ---------------------------------------------------------------------------
  // Admin actions
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/admin/meetings/actions.ts — createMeeting */
  createMeeting: protectedProcedure
    .input(
      z.object({
        title: z.string(),
        description: z.string().optional(),
        isMandatory: z.boolean().default(false),
        targetGroup: z.string().default("all_members"),
        dateOptions: z.array(
          z.object({
            starts_at: z.string(),
            ends_at: z.string().optional(),
            location: z.string().optional(),
          }),
        ),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const [meeting] = await ctx.dbAdmin
        .insert(meetings)
        .values({
          title: input.title,
          description: input.description || null,
          isMandatory: input.isMandatory,
          targetGroup: input.targetGroup,
          createdBy: ctx.profileId,
          year: new Date().getFullYear(),
          orgId: ctx.orgId,
        })
        .returning({ id: meetings.id });

      if (!meeting) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to create meeting" });
      }

      // Insert date options
      if (input.dateOptions.length > 0) {
        await ctx.dbAdmin.insert(meetingDateOptions).values(
          input.dateOptions.map((opt) => ({
            meetingId: meeting.id,
            startsAt: opt.starts_at,
            endsAt: opt.ends_at || null,
            location: opt.location || null,
            orgId: ctx.orgId,
          })),
        );
      }

      return { meetingId: meeting.id };
    }),

  /** Port from src/app/(app)/(portal)/admin/meetings/actions.ts — deleteMeeting */
  deleteMeeting: protectedProcedure.input(z.object({ meetingId: z.string() })).mutation(async ({ input, ctx }) => {
    // Soft delete: set isActive to false
    await ctx.dbAdmin
      .update(meetings)
      .set({ isActive: false })
      .where(and(eq(meetings.id, input.meetingId), eq(meetings.orgId, ctx.orgId)));
  }),

  // ---------------------------------------------------------------------------
  // Member actions
  // ---------------------------------------------------------------------------

  /** Port from src/app/(app)/(portal)/member/meetings/actions.ts — rsvpToMeeting */
  rsvpToMeeting: protectedProcedure
    .input(z.object({ meetingId: z.string(), dateOptionId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Upsert: if they already RSVPed to this meeting, update their choice
      await ctx.dbAdmin
        .insert(meetingRsvps)
        .values({
          meetingId: input.meetingId,
          dateOptionId: input.dateOptionId,
          userId,
          orgId: ctx.orgId,
        })
        .onConflictDoUpdate({
          target: [meetingRsvps.meetingId, meetingRsvps.userId],
          set: { dateOptionId: input.dateOptionId },
        });
    }),

  /** Port from src/app/(app)/(portal)/member/meetings/actions.ts — cancelRsvp */
  cancelRsvp: protectedProcedure.input(z.object({ meetingId: z.string() })).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    await ctx.dbAdmin
      .delete(meetingRsvps)
      .where(
        and(
          eq(meetingRsvps.meetingId, input.meetingId),
          eq(meetingRsvps.userId, userId),
          eq(meetingRsvps.orgId, ctx.orgId),
        ),
      );
  }),
});
