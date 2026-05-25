// Admin role taxonomy + pure helpers. The runtime `hasAdminRole`/
// `getAdminRoles` functions stay in app code because they pull
// requireOrgContext (which is per-app: root + apps/portal each have
// their own auth binding). Splitting the pure parts out lets pkg
// consumers (billing helpers, portal-ui dialogs) reference the type
// without depending on a runtime auth context.

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

export const KNOWN_ADMIN_ROLES: ReadonlySet<AdminRole> = new Set<AdminRole>([
  "finance",
  "operations",
  "membership",
  "scholarship",
]);

export const ALL_ADMIN_ROLES = Object.freeze([
  "finance",
  "operations",
  "membership",
  "scholarship",
] satisfies AdminRole[]);

/**
 * Normalize a raw adminRoles value from the profile row.
 * Trims whitespace, drops non-strings, allowlists against KNOWN_ADMIN_ROLES.
 * Treats legacy `['']` and arbitrary junk as "no tags".
 */
export function normalizeAdminRoles(raw: unknown): AdminRole[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((r): r is string => typeof r === "string")
    .map((r) => r.trim())
    .filter((r): r is AdminRole => KNOWN_ADMIN_ROLES.has(r as AdminRole));
}
