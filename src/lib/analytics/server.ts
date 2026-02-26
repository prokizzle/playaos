import { logError } from "@/lib/errors/logger";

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
