import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const NOTIFICATION_TOPICS = [
  "shift_reminders",
  "event_updates",
  "camp_announcements",
  "payment_reminders",
  "document_requests",
] as const;

type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

const DEFAULT_PREFS: Record<NotificationTopic, boolean> = {
  shift_reminders: true,
  event_updates: true,
  camp_announcements: true,
  payment_reminders: true,
  document_requests: true,
};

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { pushNotificationPrefs: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const stored = (profile.pushNotificationPrefs as Record<string, boolean>) ?? {};
    const prefs = { ...DEFAULT_PREFS, ...stored };

    return apiSuccess({
      topics: NOTIFICATION_TOPICS.map((topic) => ({
        id: topic,
        label: topicLabel(topic),
        enabled: prefs[topic] ?? true,
      })),
    });
  } catch (err) {
    logError(err, { action: "member/notifications" });
    return apiError("Failed to fetch notification preferences", 500);
  }
}

/**
 * PATCH /api/member/notifications
 * Updates push notification topic subscriptions.
 * Body: partial map of topic keys to booleans, e.g. { "shift_reminders": false }
 */
export async function PATCH(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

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

    // Read current prefs, merge updates
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { pushNotificationPrefs: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    const current = (profile?.pushNotificationPrefs as Record<string, boolean>) ?? {};
    const merged = { ...DEFAULT_PREFS, ...current, ...updates };

    await dbAdmin
      .update(profiles)
      .set({ pushNotificationPrefs: merged })
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));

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
