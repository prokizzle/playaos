import type { NotificationCategory } from "@/lib/contracts/notifications";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { getSupabaseEdgeFunctionKey, getSupabaseProjectUrl } from "@/lib/supabase/env";
import { createServiceClient } from "@/lib/supabase/server";

import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";
import { getExpoPushFunctionUrl } from "./functions";

/** No-op catch handler for fire-and-forget push calls. Import as: `.catch(pushNoop)` */
export function pushNoop() {
  // Intentionally empty — sendPush handles its own errors internally
}

async function fetchWithRetry(url: string, init: RequestInit, retries = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const response = await fetch(url, init);
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < retries - 1) {
        const delay = Math.min(100 * 2 ** attempt, 2000);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(lastError == null ? "fetchWithRetry failed with no error" : String(lastError));
}

interface SendPushOptions {
  /** Target specific users by their profile ID */
  userIds?: string[];
  /** Target all users with this role (e.g. "admin") */
  role?: string;
  /** Notification title */
  title: string;
  /** Notification body text */
  body: string;
  /** Notification category for deep-link routing on mobile */
  category: NotificationCategory;
  /** Deep link data payload for mobile apps */
  data?: Record<string, string>;
}

/**
 * Send a push notification via the Expo Push API Edge Function.
 * Tokens are stored as expo_push_token on profiles; Expo handles APNs/FCM delivery.
 *
 * Fire-and-forget: never throws, catches all errors internally,
 * and logs the attempt to the notification_log table.
 */
export async function sendPush(options: SendPushOptions): Promise<void> {
  const { userIds, role, title, body, category, data } = options;

  // Under PlayaOS, PlayaOS owns push delivery: the Expo edge function reads legacy
  // push tokens and notification_log is a legacy table, so skip both.
  if (globalBackend() === "playaos") {
    logWarning("sendPush is disabled under PLAYAOS_BACKEND=playaos; PlayaOS owns push delivery", {
      action: "sendPush.skipped.playaosBackend",
      extra: { category, role, recipientCount: userIds?.length ?? 0 },
    });
    return;
  }

  try {
    const supabaseUrl = getSupabaseProjectUrl();
    const supabaseServiceKey = getSupabaseEdgeFunctionKey();

    if (!supabaseUrl || !supabaseServiceKey) {
      logInfo("Push skipped: missing Supabase env vars", {
        action: "sendPush",
        extra: { category },
      });
      return;
    }

    const response = await fetchWithRetry(getExpoPushFunctionUrl(supabaseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${supabaseServiceKey}`,
      },
      body: JSON.stringify({
        user_ids: userIds,
        role,
        title,
        body,
        category,
        data,
      }),
    });

    const rawText = await response.text();
    let result: Record<string, unknown> = {};
    try {
      result = JSON.parse(rawText);
    } catch {
      // Non-JSON response (e.g. gateway HTML error page)
    }

    const succeeded = response.ok && result.success === true;
    const errorMessage = !succeeded
      ? ((result.error as string | undefined) ??
        (result.message as string | undefined) ??
        `HTTP ${response.status}: ${rawText.slice(0, 200)}`)
      : null;

    // Log to notification_log for audit/debugging
    const serviceClient = createServiceClient();
    await serviceClient.from("notification_log").insert({
      user_ids: userIds ?? [],
      category,
      title,
      body,
      data: data ?? {},
      status: succeeded ? "sent" : "failed",
      sent_at: succeeded ? new Date().toISOString() : null,
      error: errorMessage,
    });

    if (!succeeded) {
      const ctx = { action: "sendPush", extra: { category, userIds, role, httpStatus: response.status } };
      const isTransient = response.status === 401 || response.status === 403 || response.status >= 500;
      if (isTransient) {
        logWarning(errorMessage ?? "Push notification failed", ctx);
      } else {
        logError(new Error(errorMessage ?? "Push notification failed"), ctx);
      }
    }

    // Also broadcast in-app toast for online users (fire-and-forget)
    const broadcastRole = getBroadcastRole(category, role);
    if (broadcastRole) {
      broadcastNotification({
        role: broadcastRole,
        title,
        body,
        category,
        link: data?.link ?? getLinkForCategory(category),
      }).catch(() => {
        // Non-critical — push notification already delivered
      });
    }
  } catch (err) {
    logError(err, {
      action: "sendPush",
      extra: { category, userIds, role },
    });

    // Best-effort log even on fetch failure
    try {
      const serviceClient = createServiceClient();
      await serviceClient.from("notification_log").insert({
        user_ids: userIds ?? [],
        category,
        title,
        body,
        data: data ?? {},
        status: "failed",
        error: err instanceof Error ? err.message : "Unknown error",
      });
    } catch {
      // Truly silenced — logging already happened above
    }
  }
}
