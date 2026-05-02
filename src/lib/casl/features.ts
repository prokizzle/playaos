import { ForbiddenError } from "@/lib/errors/errors";

import type { OrgFeature } from "./abilities";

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
