/**
 * OneSignal push notification client.
 *
 * Sends notifications directly via the OneSignal REST API.
 * Replaces the previous Supabase Edge Function proxy.
 *
 * Required env vars:
 *   - ONESIGNAL_APP_ID
 *   - ONESIGNAL_REST_API_KEY
 */

import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError, logInfo } from "@/lib/errors/logger";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface OneSignalSendOptions {
  /** Target specific users by their profile ID (resolved as OneSignal external_id) */
  userIds?: string[];
  /** OneSignal subscription IDs (device-level targeting) */
  subscriptionIds?: string[];
  /** OneSignal external user IDs */
  externalUserIds?: string[];
  /** Target all users with this role */
  role?: string;
  /** Target OneSignal segments */
  segments?: string[];
  /** Notification title */
  title: string;
  /** Notification body text */
  body: string;
  /** iOS notification category */
  category?: string;
  /** Custom data payload */
  data?: Record<string, string>;
  /** iOS badge count */
  badge?: number;
}

interface OneSignalNotification {
  app_id: string;
  include_subscription_ids?: string[];
  include_aliases?: { external_id: string[] };
  included_segments?: string[];
  contents: { en: string };
  headings: { en: string };
  data?: Record<string, string>;
  ios_category?: string;
  ios_badgeType?: string;
  ios_badgeCount?: number;
}

export interface OneSignalResult {
  success: boolean;
  notification_id?: string;
  recipients?: number;
  error?: string;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Send a push notification via the OneSignal REST API.
 *
 * Resolves targeting (role -> user IDs, user IDs -> external IDs) and calls
 * OneSignal directly. Returns a result object; never throws.
 */
export async function sendOneSignalNotification(options: OneSignalSendOptions): Promise<OneSignalResult> {
  const oneSignalAppId = process.env.ONESIGNAL_APP_ID;
  const oneSignalApiKey = process.env.ONESIGNAL_REST_API_KEY;

  if (!oneSignalAppId || !oneSignalApiKey) {
    logInfo("OneSignal skipped: missing env vars (ONESIGNAL_APP_ID / ONESIGNAL_REST_API_KEY)", {
      action: "sendOneSignalNotification",
    });
    return { success: false, error: "Missing OneSignal configuration" };
  }

  try {
    const { title, body, category, data, badge } = options;

    if (!title || !body) {
      return { success: false, error: "Missing required fields: title, body" };
    }

    // Resolve targeting
    let subscriptionIds: string[] = [];
    let externalUserIds: string[] = [];

    if (options.subscriptionIds) {
      subscriptionIds = options.subscriptionIds;
    } else if (options.externalUserIds) {
      externalUserIds = options.externalUserIds;
    } else if (options.userIds) {
      // user_ids are profile IDs; OneSignal uses them as external_id
      externalUserIds = options.userIds;
    } else if (options.role) {
      const roleProfiles = await db.query.profiles.findMany({
        where: eq(profiles.role, options.role),
        columns: { id: true },
      });

      if (roleProfiles.length === 0) {
        return { success: true, recipients: 0, notification_id: undefined, error: undefined };
      }

      externalUserIds = roleProfiles.map((p) => p.id);
    }

    // Ensure at least one targeting method
    if (!options.segments?.length && subscriptionIds.length === 0 && externalUserIds.length === 0) {
      return {
        success: false,
        error: "Must specify one of: userIds, subscriptionIds, externalUserIds, role, or segments",
      };
    }

    // Build OneSignal payload
    const notification: OneSignalNotification = {
      app_id: oneSignalAppId,
      contents: { en: body },
      headings: { en: title },
    };

    if (options.segments && options.segments.length > 0) {
      notification.included_segments = options.segments;
    } else if (subscriptionIds.length > 0) {
      notification.include_subscription_ids = subscriptionIds;
    } else if (externalUserIds.length > 0) {
      notification.include_aliases = { external_id: externalUserIds };
    }

    if (category) {
      notification.ios_category = category;
    }

    if (data) {
      notification.data = data;
    }

    if (badge !== undefined) {
      notification.ios_badgeType = "SetTo";
      notification.ios_badgeCount = badge;
    }

    // Call OneSignal REST API
    const response = await fetch("https://onesignal.com/api/v1/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${oneSignalApiKey}`,
      },
      body: JSON.stringify(notification),
    });

    const result = await response.json();

    if (!response.ok) {
      const errorMsg = result.errors?.[0] || "OneSignal API error";
      logError(new Error(errorMsg), {
        action: "sendOneSignalNotification",
        extra: { status: response.status, errors: result.errors },
      });
      return { success: false, error: errorMsg };
    }

    return {
      success: true,
      notification_id: result.id,
      recipients: result.recipients || 0,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    logError(err, { action: "sendOneSignalNotification" });
    return { success: false, error: message };
  }
}
