import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { notificationLog } from "../../../../../packages/db/src/schema/schema.js";
import { adminProcedure, protectedProcedure, router } from "../trpc.js";

/**
 * Notifications router — push notifications and notification history.
 *
 * Source: src/app/(app)/(portal)/admin/notifications/actions.ts
 */
export const notificationsRouter = router({
  /** Send a push notification to selected segments. Requires admin. */
  sendPushNotification: adminProcedure
    .input(
      z.object({
        segments: z.array(z.string()).min(1),
        title: z.string().min(1).max(100),
        body: z.string().min(1).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // TODO: Requires OneSignal/push notification integration — sendOneSignalNotification()
      // Log the attempt as failed since push service is not yet wired
      await ctx.db.insert(notificationLog).values({
        userIds: [],
        category: "admin_broadcast",
        title: input.title,
        body: input.body,
        data: { segments: input.segments, sent_by: ctx.profileId },
        status: "failed",
        error: "Push notification service not yet integrated in API",
        orgId: ctx.orgId,
      });

      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires push notification service integration (OneSignal/SNS)",
      });
    }),

  /** Get recent notification history (last 20 entries). */
  getNotificationHistory: protectedProcedure.query(async ({ ctx }) => {
    const data = await ctx.db
      .select({
        id: notificationLog.id,
        category: notificationLog.category,
        title: notificationLog.title,
        body: notificationLog.body,
        data: notificationLog.data,
        status: notificationLog.status,
        error: notificationLog.error,
        sentAt: notificationLog.sentAt,
        createdAt: notificationLog.createdAt,
      })
      .from(notificationLog)
      .where(eq(notificationLog.orgId, ctx.orgId))
      .orderBy(desc(notificationLog.createdAt))
      .limit(20);

    return data.map((row) => ({
      id: row.id,
      category: row.category,
      title: row.title,
      body: row.body,
      data: (row.data ?? {}) as Record<string, unknown>,
      status: row.status,
      error: row.error,
      sent_at: row.sentAt,
      created_at: row.createdAt,
    }));
  }),
});
