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

import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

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
  /** Target all users with this role. REQUIRES `orgId` to scope the lookup. */
  role?: string;
  /** Target OneSignal segments */
  segments?: string[];
  /**
   * Tenant org ID. REQUIRED when `role` is used for targeting — without it,
   * role-based queries would resolve recipients across all tenants.
   */
  orgId?: string;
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
      if (!options.orgId) {
        const err = "orgId is required when targeting by role (would otherwise resolve recipients across tenants)";
        logError(new Error(err), { action: "sendOneSignalNotification", extra: { role: options.role } });
        return { success: false, error: err };
      }
      const roleProfiles = await db.query.profiles.findMany({
        where: and(eq(profiles.role, options.role), eq(profiles.orgId, options.orgId)),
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

    // Call OneSignal REST API. 10s timeout — OneSignal SLA is sub-second, so
    // anything beyond this is hung. AbortSignal.timeout is supported on Node 18+
    // and Next.js 15+ runtimes.
    const response = await fetch("https://onesignal.com/api/v1/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${oneSignalApiKey}`,
      },
      body: JSON.stringify(notification),
      signal: AbortSignal.timeout(10_000),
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
