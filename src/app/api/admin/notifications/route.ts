import type { NextRequest } from "next/server";

import { sendOneSignalNotification } from "@playa-os/portal-data/notifications/onesignal";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { notificationLog } from "@/lib/drizzle/schema/schema";

const sendNotificationSchema = z
  .object({
    title: z.string().min(1).max(100),
    body: z.string().min(1).max(500),
    segments: z.array(z.string()).optional(),
    userIds: z.array(z.string().uuid()).optional(),
    role: z.enum(["member", "admin", "super_admin"]).optional(),
    category: z.string().default("admin_broadcast"),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((d) => d.segments?.length || d.userIds?.length || d.role, {
    message: "Must specify at least one of: segments, userIds, or role",
  });

/**
 * GET /api/admin/notifications
 * Returns notification history for admin dashboard.
 * Query params:
 *   - limit: max results (default 20, max 100)
 *   - offset: pagination offset (default 0)
 *   - status: filter by status (sent, failed, pending)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  if (!["admin", "super_admin"].includes(user.role || "")) {
    return apiError("Admin access required", 403);
  }

  try {
    const orgId = user.orgId;
    const { searchParams } = new URL(request.url);
    const limit = Math.min(Number.parseInt(searchParams.get("limit") || "20", 10), 100);
    const offset = Number.parseInt(searchParams.get("offset") || "0", 10);
    const status = searchParams.get("status");

    const conditions = [eq(notificationLog.orgId, orgId)];
    if (status) {
      conditions.push(eq(notificationLog.status, status));
    }

    const whereClause = and(...conditions);

    const [notifications, countResult] = await Promise.all([
      db.query.notificationLog.findMany({
        where: whereClause,
        orderBy: [desc(notificationLog.createdAt)],
        limit,
        offset,
      }),
      db.select({ count: sql<number>`count(*)` }).from(notificationLog).where(whereClause),
    ]);

    const total = Number(countResult[0]?.count ?? 0);

    const transformed = notifications.map((n) => ({
      id: n.id,
      userIds: n.userIds,
      category: n.category,
      title: n.title,
      body: n.body,
      data: n.data,
      status: n.status,
      error: n.error,
      sentAt: n.sentAt,
      createdAt: n.createdAt,
    }));

    return apiSuccess({
      notifications: transformed,
      total,
      limit,
      offset,
    });
  } catch (err) {
    logError(err, { action: "admin/notifications" });
    return apiError("Failed to fetch notification history", 500);
  }
}

/**
 * POST /api/admin/notifications
 * Send a push notification via OneSignal. Supports targeting by:
 *   - segments: OneSignal segment names (e.g., ["Subscribed Users"])
 *   - userIds: specific user UUIDs
 *   - role: send to all users with a given role
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  if (!["admin", "super_admin"].includes(user.role || "")) {
    return apiError("Admin access required", 403);
  }

  try {
    const orgId = user.orgId;
    const reqBody = await request.json();
    const validated = sendNotificationSchema.safeParse(reqBody);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { title, body, segments, userIds, role, category, data: extraData } = validated.data;

    // Send via OneSignal directly (no edge function)
    const result = await sendOneSignalNotification({
      userIds,
      role,
      segments,
      title,
      body,
      category,
      data: extraData as Record<string, string> | undefined,
    });

    if (!result.success) {
      // Log failure
      await db.insert(notificationLog).values({
        userIds: userIds ?? [],
        category,
        title,
        body,
        data: { ...extraData, segments, sent_by: user.id },
        status: "failed",
        error: result.error || "Unknown error",
        orgId,
      });
      return apiError(result.error || "Failed to send notification", 502);
    }

    // Log success
    await db.insert(notificationLog).values({
      userIds: userIds ?? [],
      category,
      title,
      body,
      data: {
        ...extraData,
        segments,
        sent_by: user.id,
        notification_id: result.notification_id,
      },
      status: "sent",
      sentAt: new Date().toISOString(),
      orgId,
    });

    return apiSuccess(
      {
        sent: true,
        recipients: result.recipients,
        notificationId: result.notification_id,
      },
      201,
    );
  } catch (err) {
    logError(err, { action: "admin/notifications" });
    const message = err instanceof Error ? err.message : "Failed to send notification";
    return apiError(message, 500);
  }
}
