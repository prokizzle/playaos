import { dbAdmin, orgAbilities, type Tx } from "@playa-os/db";

import { DEFAULT_ROLE_ABILITIES } from "./presets";

/**
 * Seeds the org_abilities table with default role rules for a new org.
 * Called once at org creation. Rules can be customized per org afterwards.
 *
 * Accepts an optional Drizzle transaction so createOrg can include the seed
 * in one atomic write block alongside the org + profile inserts. Without
 * `tx`, runs on the shared `db` client.
 */
export async function seedOrgAbilities(orgId: string, tx?: Tx): Promise<void> {
  const rows = Object.entries(DEFAULT_ROLE_ABILITIES).flatMap(([role, rules]) =>
    rules.map((rule) => ({
      orgId,
      role,
      action: rule.action,
      subject: rule.subject,
      inverted: rule.inverted ?? false,
    })),
  );
  if (rows.length === 0) return;
  await (tx ?? dbAdmin).insert(orgAbilities).values(rows);
}
