import { ForbiddenError } from "@playa-os/shared";

import { ORG_FEATURES, type OrgFeature } from "./abilities";
import { buildPresetFeatureMap, ORG_PRESETS, type OrgPreset } from "./presets";

/**
 * Narrow a jsonb-typed value (Drizzle types unparameterised `jsonb()` as
 * `unknown`) to a `Record<string, unknown>`. Returns false on null, arrays,
 * primitives — anywhere `flag in value` would throw or behave unexpectedly.
 *
 * Lives alongside isFeatureEnabled so layouts and any other consumer reading
 * `organizations.features` can guard with the same predicate (the alternative
 * was inline copies in PortalLayout + AdminLayout — easy to drift).
 */
export function isPlainFeaturesObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Per-org feature toggle check. Reads `organizations.features` jsonb directly
 * (not the cached CASL ability) so admin-driven toggle changes take effect on
 * the very next request without re-deriving the ability from preset.
 *
 * **Critical invariant:** an absent flag is treated as ALLOWED, never denied.
 *
 * - Empty/missing `features` jsonb (legacy orgs predating the preset system) → all enabled.
 * - Flag absent from a populated `features` map (org pre-dates this specific
 *   flag) → enabled. Lets new flags ship as no-ops; admins opt out explicitly.
 * - Flag present with value `null` → also enabled. Phase 4's admin UI may
 *   write `null` to mean "reset to default / unset"; treating it as
 *   "absent" here avoids a footgun where a reset silently disables the
 *   feature instead of falling through to default-allow.
 *
 * If we ever want default-deny, that decision belongs in a follow-up issue
 * with a backfill plan; flipping the default silently here would regress every
 * existing org's surface area.
 */
export function isFeatureEnabled(features: Record<string, unknown> | null | undefined, flag: OrgFeature): boolean {
  if (!features) return true;
  if (!(flag in features)) return true;
  const value = features[flag];
  if (value === null || value === undefined) return true;
  return Boolean(value);
}

/**
 * Server-side feature guard for actions that mutate flagged surfaces. Throws
 * ForbiddenError so `withErrorHandling` maps it to the standard FORBIDDEN
 * Result code; pages should prefer `redirect()` instead since a navigation
 * surfacing a 403 is worse UX than a redirect to /admin.
 *
 * Pulled out of `requireOrgContext` deliberately — not every server action
 * touches a flagged surface, and bundling adds an extra `features` lookup
 * to call sites that don't need it.
 */
export function requireFeatureFromOrg(features: Record<string, unknown> | null | undefined, flag: OrgFeature): void {
  if (!isFeatureEnabled(features, flag)) {
    throw new ForbiddenError(`Feature "${flag}" is disabled for this org`);
  }
}

/** Resolve one event capability from organization defaults, explicit org policy, and event policy.
 * Organization disables are an upper bound: an event override cannot re-enable them.
 * Legacy organizations without a preset or explicit flag retain the historical allow default.
 */
export function isEventFeatureEnabled(input: {
  orgFeatures: Record<string, unknown> | null | undefined;
  orgPreset?: string | null;
  eventPreset?: string | null;
  eventOverrides?: Record<string, boolean> | null;
  feature: OrgFeature;
}): boolean {
  const { orgFeatures, orgPreset, eventPreset, eventOverrides, feature } = input;
  if ((orgPreset != null && !isOrgPreset(orgPreset)) || (eventPreset != null && !isOrgPreset(eventPreset)))
    return false;
  const knownOrgPreset = isOrgPreset(orgPreset) ? orgPreset : null;
  const knownEventPreset = isOrgPreset(eventPreset) ? eventPreset : null;
  const orgDefaults = knownOrgPreset ? buildPresetFeatureMap(knownOrgPreset) : null;
  const eventDefaults = knownEventPreset ? buildPresetFeatureMap(knownEventPreset) : null;
  const legacyDefault = !knownOrgPreset;
  const orgDefault = orgDefaults?.[feature] ?? legacyDefault;
  const orgExplicit = readExplicitFeature(orgFeatures, feature);
  const orgEnabled = orgExplicit ?? orgDefault;
  const eventDefault = eventDefaults?.[feature] ?? orgEnabled;
  const requested = eventOverrides?.[feature] ?? eventDefault;
  return orgEnabled && requested;
}

function isOrgPreset(value: string | null | undefined): value is OrgPreset {
  return value !== null && value !== undefined && (ORG_PRESETS as readonly string[]).includes(value);
}

function readExplicitFeature(
  features: Record<string, unknown> | null | undefined,
  feature: OrgFeature,
): boolean | null {
  if (!features || !Object.hasOwn(features, feature)) return null;
  const value = features[feature];
  return typeof value === "boolean" ? value : null;
}

/** Runtime tuple exported for callers validating complete capability maps. */
export const EVENT_FEATURES = ORG_FEATURES;
