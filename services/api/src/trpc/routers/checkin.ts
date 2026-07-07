import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

// Import schema tables from packages/db via relative path
import { checkinLog, profiles } from "../../../../../packages/db/src/schema/schema";
import { adminProcedure, router } from "../trpc";

export const checkinRouter = router({
  /** Port from src/app/(app)/(portal)/admin/checkin/actions.ts — getPresenceList */
  getPresenceList: adminProcedure.query(async ({ ctx }) => {
    const data = await ctx.dbAdmin
      .select({
        id: checkinLog.id,
        userId: checkinLog.userId,
        type: checkinLog.type,
        checkedInAt: checkinLog.checkedInAt,
        notes: checkinLog.notes,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(checkinLog)
      .leftJoin(profiles, eq(checkinLog.userId, profiles.id))
      .where(and(isNull(checkinLog.checkedOutAt), eq(checkinLog.orgId, ctx.orgId)))
      .orderBy(desc(checkinLog.checkedInAt));

    return data.map((row) => ({
      checkinId: row.id,
      userId: row.userId,
      name: row.profileName ?? "Unknown",
      email: row.profileEmail ?? "",
      type: row.type,
      checkedInAt: row.checkedInAt,
      notes: row.notes,
    }));
  }),

  /** Port from src/app/(app)/(portal)/admin/checkin/actions.ts — getActiveMembers */
  getActiveMembers: adminProcedure.query(async ({ ctx }) => {
    const data = await ctx.dbAdmin
      .select({ id: profiles.id, name: profiles.name, email: profiles.email })
      .from(profiles)
      .where(and(eq(profiles.status, "active"), eq(profiles.orgId, ctx.orgId)))
      .orderBy(profiles.name);

    return data.map((m) => ({ id: m.id, name: m.name ?? "Unknown", email: m.email }));
  }),

  /** Port from src/app/(app)/(portal)/admin/checkin/actions.ts — getCheckinHistory */
  getCheckinHistory: adminProcedure
    .input(z.object({ limit: z.number().default(50) }).optional())
    .query(async ({ input, ctx }) => {
      const limit = input?.limit ?? 50;

      const data = await ctx.dbAdmin
        .select({
          id: checkinLog.id,
          userId: checkinLog.userId,
          type: checkinLog.type,
          checkedInAt: checkinLog.checkedInAt,
          checkedOutAt: checkinLog.checkedOutAt,
          notes: checkinLog.notes,
          profileName: profiles.name,
          profileEmail: profiles.email,
        })
        .from(checkinLog)
        .leftJoin(profiles, eq(checkinLog.userId, profiles.id))
        .where(eq(checkinLog.orgId, ctx.orgId))
        .orderBy(desc(checkinLog.checkedInAt))
        .limit(limit);

      return data.map((row) => ({
        id: row.id,
        userId: row.userId,
        name: row.profileName ?? "Unknown",
        email: row.profileEmail ?? "",
        type: row.type,
        checkedInAt: row.checkedInAt,
        checkedOutAt: row.checkedOutAt,
        notes: row.notes,
      }));
    }),

  /** Port from src/app/(app)/(portal)/admin/checkin/actions.ts — checkIn */
  checkIn: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        type: z.string(),
        notes: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin.insert(checkinLog).values({
        userId: input.userId,
        type: input.type || "general",
        notes: input.notes || null,
        orgId: ctx.orgId,
      });

      // Note: analytics tracking (track()) and cache invalidation (invalidate.adminCheckin())
      // are Next.js-specific — omitted for standalone API service.
    }),

  /** Port from src/app/(app)/(portal)/admin/checkin/actions.ts — checkOut */
  checkOut: adminProcedure.input(z.object({ checkinId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .update(checkinLog)
      .set({ checkedOutAt: new Date().toISOString() })
      .where(and(eq(checkinLog.id, input.checkinId), eq(checkinLog.orgId, ctx.orgId)));
  }),
});
