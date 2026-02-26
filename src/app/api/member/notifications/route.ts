import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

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
  const { user, error } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const serviceClient = createServiceClient();

    const { data: profile, error: queryError } = await serviceClient
      .from("profiles")
      .select("push_notification_prefs")
      .eq("id", user.id)
      .single();

    if (queryError || !profile) {
      return apiError("Profile not found", 404);
    }

    const stored = (profile.push_notification_prefs as Record<string, boolean>) ?? {};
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
  const { user, error } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = updatePrefsSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const updates = validated.data;
    if (Object.keys(updates).length === 0) {
      return apiError("No preferences to update", 400);
    }

    const serviceClient = createServiceClient();

    // Read current prefs, merge updates
    const { data: profile } = await serviceClient
      .from("profiles")
      .select("push_notification_prefs")
      .eq("id", user.id)
      .single();

    const current = (profile?.push_notification_prefs as Record<string, boolean>) ?? {};
    const merged = { ...DEFAULT_PREFS, ...current, ...updates };

    const { error: updateError } = await serviceClient
      .from("profiles")
      .update({ push_notification_prefs: merged } as never)
      .eq("id", user.id);

    if (updateError) throw updateError;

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
