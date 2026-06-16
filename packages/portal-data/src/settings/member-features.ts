/**
 * Member-feature ACL registry + pure helpers. NO server/db imports — safe to
 * import from client components (the member nav) and the middleware/layout.
 * The DB read/write helpers live in ./member-features-store.
 */

export interface MemberFeature {
  /** Stable id, e.g. "shifts". Also the camp_settings key suffix. */
  key: string;
  label: string;
  /** Sidebar group heading (mirrors member-nav sections). */
  group: "Camp" | "Payments" | "Resources";
  /** Route prefix this feature owns under /member. */
  pathPrefix: string;
}

/** Feature key -> enabled. A missing key means enabled (default-on). */
export type MemberFeatureAccess = Record<string, boolean>;

/**
 * Admin-toggleable member features. Core routes (dashboard, profile, settings,
 * onboarding) are intentionally absent — they are never gated.
 *
 * `marketplace` is an external, env-gated link (no /member route); it is listed
 * so admins can hide it from the nav, but it has no route to block.
 */
export const MEMBER_FEATURES: readonly MemberFeature[] = [
  { key: "shelter", label: "Shelter", group: "Camp", pathPrefix: "/member/shelter" },
  { key: "shifts", label: "Shifts", group: "Camp", pathPrefix: "/member/shifts" },
  { key: "meetings", label: "Meetings", group: "Camp", pathPrefix: "/member/meetings" },
  { key: "commitments", label: "Commitments", group: "Camp", pathPrefix: "/member/commitments" },
  { key: "documents", label: "Documents", group: "Camp", pathPrefix: "/member/documents" },
  { key: "important-dates", label: "Important Dates", group: "Camp", pathPrefix: "/member/important-dates" },
  { key: "payments", label: "Payments", group: "Payments", pathPrefix: "/member/payments" },
  { key: "pay-dues", label: "Pay Dues", group: "Payments", pathPrefix: "/member/pay-dues" },
  { key: "pay-rv-fees", label: "Pay RV Fees", group: "Payments", pathPrefix: "/member/pay-rv-fees" },
  { key: "packing", label: "Packing List", group: "Resources", pathPrefix: "/member/packing" },
  { key: "checklist", label: "Checklist", group: "Resources", pathPrefix: "/member/checklist" },
  { key: "referrals", label: "Referrals", group: "Resources", pathPrefix: "/member/referrals" },
  { key: "directory", label: "Directory", group: "Resources", pathPrefix: "/member/directory" },
  { key: "playa", label: "Playa Resources", group: "Resources", pathPrefix: "/member/playa" },
  { key: "bikes", label: "Bikes", group: "Resources", pathPrefix: "/member/bikes" },
  { key: "marketplace", label: "Marketplace", group: "Resources", pathPrefix: "/member/marketplace" },
];

export const MEMBER_FEATURE_KEYS: readonly string[] = MEMBER_FEATURES.map((f) => f.key);

/** camp_settings key for a feature toggle. */
export function memberFeatureSettingKey(featureKey: string): string {
  return `member_feature.${featureKey}`;
}

/**
 * Map a pathname to its registered feature key, or null for core/unknown routes.
 * Longest matching prefix wins so a feature can't be shadowed by a shorter one.
 */
export function featureKeyForPath(pathname: string): string | null {
  let match: MemberFeature | null = null;
  for (const feature of MEMBER_FEATURES) {
    if (pathname === feature.pathPrefix || pathname.startsWith(`${feature.pathPrefix}/`)) {
      if (!match || feature.pathPrefix.length > match.pathPrefix.length) match = feature;
    }
  }
  return match?.key ?? null;
}

/** A feature is enabled unless explicitly disabled (missing = enabled). */
export function isFeatureEnabled(access: MemberFeatureAccess, featureKey: string): boolean {
  return access[featureKey] !== false;
}

/** A path is allowed unless it maps to a registered feature that is disabled. */
export function isPathAllowed(access: MemberFeatureAccess, pathname: string): boolean {
  const key = featureKeyForPath(pathname);
  if (!key) return true;
  return isFeatureEnabled(access, key);
}
