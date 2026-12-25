import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { PushPreferencesNotFound } from "@/lib/playaos/domains/push-preferences";
import { globalBackend } from "@/lib/playaos/flag";

const NOTIFICATION_TOPICS = [
  "shift_reminders",
  "event_updates",
  "camp_announcements",
  "payment_reminders",
  "document_requests",
] as const;

type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

const updatePrefsSchema = z.object({
  shift_reminders: z.boolean().optional(),
  event_updates: z.boolean().optional(),
  camp_announcements: z.boolean().optional(),
  payment_reminders: z.boolean().optional(),
  document_requests: z.boolean().optional(),
});

/**
 * GET /api/member/notifications
 * Returns the authenticated member's push notification topic subscriptions.
 */
export async function GET(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const prefs = await (
      playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
    ).preferences.getPush(user.id);

    return apiSuccess({
      topics: NOTIFICATION_TOPICS.map((topic) => ({
        id: topic,
        label: topicLabel(topic),
        enabled: prefs[topic] ?? true,
      })),
    });
  } catch (err) {
    logError(err, { action: "member/notifications" });
    if (err instanceof PushPreferencesNotFound) return apiError(err.message, 404);
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    return apiError("Failed to fetch notification preferences", 500);
  }
}

/**
 * PATCH /api/member/notifications
 * Updates push notification topic subscriptions.
 * Body: partial map of topic keys to booleans, e.g. { "shift_reminders": false }
 */
export async function PATCH(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = updatePrefsSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const updates = validated.data;
    if (Object.keys(updates).length === 0) {
      return apiError("No preferences to update", 400);
    }

    const merged = await (
      playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
    ).preferences.updatePush(user.id, updates);

    return apiSuccess({
      success: true,
      topics: NOTIFICATION_TOPICS.map((topic) => ({
        id: topic,
        label: topicLabel(topic),
        enabled: merged[topic] ?? true,
      })),
    });
  } catch (err) {
    logError(err, { action: "member/notifications" });
    if (err instanceof PushPreferencesNotFound) return apiError(err.message, 404);
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    const message = err instanceof Error ? err.message : "Failed to update notification preferences";
    return apiError(message, 500);
  }
}

function topicLabel(topic: NotificationTopic): string {
  const labels: Record<NotificationTopic, string> = {
    shift_reminders: "Shift Reminders",
    event_updates: "Event Updates",
    camp_announcements: "Camp Announcements",
    payment_reminders: "Payment Reminders",
    document_requests: "Document Requests",
  };
  return labels[topic];
}
