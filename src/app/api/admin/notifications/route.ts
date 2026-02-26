import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/supabase/env";
import { createServiceClient } from "@/lib/supabase/server";

const sendNotificationSchema = z
  .object({
    title: z.string().min(1).max(100),
    body: z.string().min(1).max(500),
    segments: z.array(z.string()).optional(),
    userIds: z.array(z.string().uuid()).optional(),
    role: z.enum(["member", "admin", "super_admin"]).optional(),
    category: z.string().default("admin_broadcast"),
    data: z.record(z.unknown()).optional(),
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
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const { searchParams } = new URL(request.url);
    const limit = Math.min(Number.parseInt(searchParams.get("limit") || "20", 10), 100);
    const offset = Number.parseInt(searchParams.get("offset") || "0", 10);
    const status = searchParams.get("status");

    const serviceClient = createServiceClient();

    let query = serviceClient
      .from("notification_log")
      .select("id, user_ids, category, title, body, data, status, error, sent_at, created_at", {
        count: "exact",
      })
      .order("created_at", { ascending: false });

    if (status) {
      query = query.eq("status", status);
    }

    query = query.range(offset, offset + limit - 1);

    const { data: notifications, error: queryError, count } = await query;

    if (queryError) throw queryError;

    const transformed = (notifications || []).map((n) => ({
      id: n.id,
      userIds: n.user_ids,
      category: n.category,
      title: n.title,
      body: n.body,
      data: n.data,
      status: n.status,
      error: n.error,
      sentAt: n.sent_at,
      createdAt: n.created_at,
    }));

    return apiSuccess({
      notifications: transformed,
      total: count || 0,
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
 * Send a push notification. Supports targeting by:
 *   - segments: OneSignal segment names (e.g., ["Subscribed Users"])
 *   - userIds: specific user UUIDs
 *   - role: send to all users with a given role
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const reqBody = await request.json();
    const validated = sendNotificationSchema.safeParse(reqBody);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const { title, body, segments, userIds, role, category, data: extraData } = validated.data;

    const serviceClient = createServiceClient();

    // If targeting by role, resolve user IDs
    let resolvedUserIds = userIds || [];
    if (role) {
      const { data: roleUsers, error: roleError } = await serviceClient.from("profiles").select("id").eq("role", role);

      if (roleError) throw roleError;
      const roleIds = (roleUsers || []).map((u) => u.id);
      resolvedUserIds = [...resolvedUserIds, ...roleIds];
    }

    // Build edge function payload
    const payload: Record<string, unknown> = {
      title,
      body,
      category,
      data: extraData,
    };

    if (segments?.length) {
      payload.segments = segments;
    }
    if (resolvedUserIds.length > 0) {
      payload.user_ids = resolvedUserIds;
    }

    // Call edge function
    const supabaseUrl = getSupabaseUrl();
    const supabaseAnonKey = getSupabasePublishableKey();

    if (!supabaseUrl || !supabaseAnonKey) {
      return apiError("Supabase configuration missing", 500);
    }

    const response = await fetch(`${supabaseUrl}/functions/v1/send-onesignal-notification`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      body: JSON.stringify(payload),
    });

    const result = await response.json();

    if (!result.success) {
      // Log failure
      await serviceClient.from("notification_log").insert({
        user_ids: resolvedUserIds,
        category,
        title,
        body,
        data: { ...extraData, segments, sent_by: user.id },
        status: "failed",
        error: result.error || "Unknown error",
      });
      return apiError(result.error || "Failed to send notification", 502);
    }

    // Log success
    await serviceClient.from("notification_log").insert({
      user_ids: resolvedUserIds,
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
      sent_at: new Date().toISOString(),
    });

    return apiSuccess(
      {
        sent: true,
        recipients: result.recipients as number,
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
