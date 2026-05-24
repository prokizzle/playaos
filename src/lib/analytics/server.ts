import { logError } from "@playa-os/portal-infra/errors/logger";
import { isQueueEnabled } from "@playa-os/portal-infra/queue/config";
import { enqueue } from "@playa-os/portal-infra/queue/producer";
import type { AnalyticsPayload } from "@playa-os/portal-infra/queue/types";

import { brevoDestination } from "./destinations/brevo";
import { resendDestination } from "./destinations/resend";
import { segmentDestination } from "./destinations/segment";
import type { Destination } from "./types";

const destinations: Destination[] = [segmentDestination, resendDestination, brevoDestination];

/**
 * Identify a user across all analytics destinations.
 * Fire-and-forget — errors are logged per-destination but never thrown.
 */
export function identify(userId: string, traits: Record<string, unknown>) {
  for (const dest of destinations) {
    try {
      const result = dest.identify(userId, traits);
      // If async, catch rejections
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch((e) => {
          logError(e, { action: `analytics.${dest.name}.identify` });
        });
      }
    } catch (e) {
      logError(e, { action: `analytics.${dest.name}.identify` });
    }
  }
}

/**
 * Track an event across all analytics destinations that support tracking.
 * Fire-and-forget — errors are logged per-destination but never thrown.
 */
export function track(userId: string, event: string, properties?: Record<string, unknown>) {
  // Queue path: enqueue track event
  if (isQueueEnabled("analytics")) {
    const payload: AnalyticsPayload = {
      type: "analytics",
      action: "track",
      userId,
      event,
      data: properties,
      retryCount: 0,
    };
    enqueue("analytics", payload).catch((e) => {
      logError(e, { action: "track.enqueue", extra: { event } });
    });
    return;
  }

  for (const dest of destinations) {
    if (!dest.track) continue;
    try {
      const result = dest.track(userId, event, properties);
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch((e) => {
          logError(e, { action: `analytics.${dest.name}.track`, extra: { event } });
        });
      }
    } catch (e) {
      logError(e, { action: `analytics.${dest.name}.track`, extra: { event } });
    }
  }
}

// biome-ignore lint/suspicious/noEmptyBlockStatements: intentional no-op for fire-and-forget pattern
export function trackNoop() {}
