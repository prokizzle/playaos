import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getExpoPushFunctionUrl } from "@/lib/notifications/functions";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { getSupabaseEdgeFunctionKey, getSupabaseProjectUrl } from "@/lib/supabase/env";
import { createServiceClient } from "@/lib/supabase/server";

const sendNotificationSchema = z
  .object({
    title: z.string().min(1).max(100),
    body: z.string().min(1).max(500),
    userIds: z.array(z.string().uuid()).optional(),
    role: z.enum(["member", "admin", "all"]).optional(),
    category: z.string().default("admin_broadcast"),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((d) => d.userIds?.length || d.role, {
    message: "Must specify at least one of: userIds or role",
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
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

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
 * Send a push notification via Expo Push API. Supports targeting by:
 *   - userIds: specific user UUIDs
 *   - role: "member" | "admin" | "all"
 */
export async function POST(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const reqBody = await request.json();
    const validated = sendNotificationSchema.safeParse(reqBody);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { title, body, userIds, role, category, data: extraData } = validated.data;

    const serviceClient = createServiceClient();

    const supabaseUrl = getSupabaseProjectUrl();
    const supabaseEdgeKey = getSupabaseEdgeFunctionKey();

    if (!supabaseUrl || !supabaseEdgeKey) {
      return apiError("Supabase edge function configuration missing", 500);
    }

    const response = await fetch(getExpoPushFunctionUrl(supabaseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${supabaseEdgeKey}`,
      },
      body: JSON.stringify({
        user_ids: userIds,
        role,
        title,
        body,
        category,
        data: extraData,
      }),
    });

    const result = await response.json();

    if (!result.success) {
      await serviceClient.from("notification_log").insert({
        user_ids: userIds ?? [],
        category,
        title,
        body,
        data: { ...extraData, audience: role, sent_by: user.id },
        status: "failed",
        error: result.error || "Unknown error",
      });
      return apiError(result.error || "Failed to send notification", 502);
    }

    await serviceClient.from("notification_log").insert({
      user_ids: userIds ?? [],
      category,
      title,
      body,
      data: { ...extraData, audience: role, sent_by: user.id },
      status: "sent",
      sent_at: new Date().toISOString(),
    });

    return apiSuccess({ sent: result.sent as number }, 201);
  } catch (err) {
    logError(err, { action: "admin/notifications" });
    const message = err instanceof Error ? err.message : "Failed to send notification";
    return apiError(message, 500);
  }
}
