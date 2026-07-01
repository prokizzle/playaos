/**
 * Plan tier catalog. Lives in @playa-os/db so both the portal app and the
 * services/api Hono server can read it without a cross-package import that
 * goes the wrong direction. Portal's `src/config/plans.ts` re-exports from
 * here as a compat shim.
 *
 * Adding a new tier? Update PLANS, then audit:
 *   - packages/db/src/plan-limits.ts (limit lookups)
 *   - packages/db/src/rate-limits.ts PER_PLAN_LIMIT (per-tier API quotas)
 *   - supabase/migrations seed of canonical fee_tiers (if needed)
 */

export interface PlanDefinition {
  id: PlanId;
  name: string;
  description: string;
  priceMonthly: number; // USD/month (0 = free)
  priceAnnual: number; // USD/year (0 = free)
  maxMembers: number;
  maxAdmins: number;
  maxCamps: number;
  maxBroadcasts: number;
  memberPortal: boolean; // applications, dues, member-facing features
  customDomain: boolean;
  campScopedMarketplace: boolean; // members-only, camp-scoped marketplace (M5, paid feature)
  support: string;
}

/** Closed set of plan tier identifiers that the platform recognizes. */
export type PlanId = "free" | "camp" | "network";

// Record<PlanId, ...> enforces exhaustiveness: adding a new PlanId without
// a matching PLANS entry is a compile error.
export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    description: "Admin tools for small or new camps",
    priceMonthly: 0,
    priceAnnual: 0,
    maxMembers: 10,
    maxAdmins: 5,
    maxCamps: 1,
    maxBroadcasts: 0,
    memberPortal: false,
    customDomain: false,
    campScopedMarketplace: false,
    support: "Community",
  },
  camp: {
    id: "camp",
    name: "Camp",
    description: "Full member lifecycle for active camps",
    priceMonthly: 19,
    priceAnnual: 190,
    maxMembers: 200,
    maxAdmins: 10,
    maxCamps: 1,
    maxBroadcasts: 1000,
    memberPortal: true,
    customDomain: true,
    campScopedMarketplace: true,
    support: "Email",
  },
  network: {
    id: "network",
    name: "Network",
    description: "For collectives and multi-camp organizations",
    priceMonthly: 49,
    priceAnnual: 490,
    maxMembers: Number.POSITIVE_INFINITY,
    maxAdmins: Number.POSITIVE_INFINITY,
    maxCamps: 10,
    maxBroadcasts: Number.POSITIVE_INFINITY,
    memberPortal: true,
    customDomain: true,
    campScopedMarketplace: true,
    support: "Priority",
  },
};

/** All valid plan IDs, derived from the canonical PLANS catalog. */
export const PLAN_IDS = Object.keys(PLANS) as readonly PlanId[];

const VALID_PLAN_IDS_SET = new Set<string>(PLAN_IDS);

/**
 * Narrows a raw DB string to PlanId, falling back to "free" for any value not
 * in the PLANS catalog. Warns for non-null/non-undefined values that aren't
 * recognized — including "" which indicates data corruption.
 */
export function toPlanId(raw: string | null | undefined): PlanId {
  if (raw != null && VALID_PLAN_IDS_SET.has(raw)) return raw as PlanId;
  if (raw != null) {
    // biome-ignore lint/suspicious/noConsole: surface config drift at DB boundary
    console.warn(`Unknown plan tier ${JSON.stringify(raw)} — treating as free.`);
  }
  return "free";
}
