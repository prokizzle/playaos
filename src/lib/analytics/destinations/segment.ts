import { logError } from "@playa-os/portal-infra/errors/logger";
import { Analytics } from "@segment/analytics-node";

import type { Destination } from "../types";

let instance: Analytics | null = null;

function getAnalytics(): Analytics | null {
  if (!process.env.SEGMENT_WRITE_KEY) return null;
  if (!instance) {
    instance = new Analytics({ writeKey: process.env.SEGMENT_WRITE_KEY });
  }
  return instance;
}

export const segmentDestination: Destination = {
  name: "segment",

  identify(userId: string, traits: Record<string, unknown>) {
    try {
      getAnalytics()?.identify({ userId, traits });
    } catch (e) {
      logError(e, { action: "analytics.segment.identify" });
    }
  },

  track(userId: string, event: string, properties?: Record<string, unknown>) {
    try {
      getAnalytics()?.track({ userId, event, properties });
    } catch (e) {
      logError(e, { action: "analytics.segment.track", extra: { event } });
    }
  },
};
