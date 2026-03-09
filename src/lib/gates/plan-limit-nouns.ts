/** Shared noun mapping for plan limit display strings */
const PLAN_LIMIT_NOUNS: Record<string, { singular: string; plural: string }> = {
  members: { singular: "member", plural: "members" },
  admins: { singular: "admin user", plural: "admin users" },
  camps: { singular: "organization", plural: "organizations" },
  broadcasts: { singular: "monthly broadcast", plural: "monthly broadcasts" },
  customDomain: { singular: "custom domain", plural: "custom domains" },
  email: { singular: "email integration", plural: "email integrations" },
};

/** Returns the correct singular/plural noun for a limit name and count. */
export function getPlanLimitNoun(limitName: string, count: number): string {
  const entry = PLAN_LIMIT_NOUNS[limitName];
  if (!entry) return limitName;
  return count === 1 ? entry.singular : entry.plural;
}
