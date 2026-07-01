// Pure noun-formatting helper. Lives in its own module (no imports) so
// it can be consumed from client/browser bundles without dragging in
// drizzle-orm or postgres-js. Exposed via the `@playa-os/db/plan-limit-nouns`
// package export — see packages/db/package.json `exports` map.

const PLAN_LIMIT_NOUNS: Record<string, { singular: string; plural: string }> = {
  members: { singular: "member", plural: "members" },
  admins: { singular: "admin user", plural: "admin users" },
  camps: { singular: "organization", plural: "organizations" },
  broadcasts: { singular: "monthly broadcast", plural: "monthly broadcasts" },
  customDomain: { singular: "custom domain", plural: "custom domains" },
  campScopedMarketplace: { singular: "camp-scoped marketplace", plural: "camp-scoped marketplaces" },
  email: { singular: "email integration", plural: "email integrations" },
};

/** Returns the correct singular/plural noun for a limit name and count. */
export function getPlanLimitNoun(limitName: string, count: number): string {
  const entry = PLAN_LIMIT_NOUNS[limitName];
  if (!entry) return limitName;
  return count === 1 ? entry.singular : entry.plural;
}
