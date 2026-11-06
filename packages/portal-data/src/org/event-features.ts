import { EVENT_FEATURES, isEventFeatureEnabled, isPlainFeaturesObject } from "@playa-os/casl/features";
import { dbAdmin } from "@playa-os/db/client";
import { events, organizations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import type { EffectiveEventFeatures } from "./event-feature-routes";

export type { EffectiveEventFeatures } from "./event-feature-routes";

interface FeatureOrg {
  preset: string | null;
  features: unknown;
}

interface FeatureEvent {
  preset: string | null;
  featureOverrides: Record<string, boolean> | null;
}

/**
 * Resolve every feature for an organization and, when given, one of its events. Each flag is the
 * org's capability (an absent flag means enabled) intersected with the event's preset and
 * overrides; an event can narrow the org, never widen it.
 */
export function resolveEffectiveEventFeatures(org: FeatureOrg, event: FeatureEvent | null): EffectiveEventFeatures {
  const orgFeatures = isPlainFeaturesObject(org.features) ? org.features : null;
  return Object.fromEntries(
    EVENT_FEATURES.map((feature) => [
      feature,
      isEventFeatureEnabled({
        orgFeatures,
        orgPreset: org.preset,
        eventPreset: event?.preset,
        eventOverrides: event?.featureOverrides,
        feature,
      }),
    ]),
  ) as EffectiveEventFeatures;
}

/**
 * Effective features for an org's selected event, or the org alone when no event is selected.
 * Returns null when the org, or an event given for it, does not exist, so callers fail closed.
 */
export async function getEffectiveEventFeatures(
  orgId: string,
  eventId: string | null | undefined,
): Promise<EffectiveEventFeatures | null> {
  const [org, event] = await Promise.all([
    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { preset: true, features: true },
    }),
    eventId
      ? dbAdmin.query.events.findFirst({
          where: and(eq(events.orgId, orgId), eq(events.id, eventId)),
          columns: { preset: true, featureOverrides: true },
        })
      : Promise.resolve(null),
  ]);
  if (!org || (eventId && !event)) return null;
  return resolveEffectiveEventFeatures(org, event ?? null);
}
