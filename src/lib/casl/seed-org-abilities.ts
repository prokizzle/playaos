import { db } from "@/lib/drizzle";
import { orgAbilities } from "@/lib/drizzle/schema/schema";

import { DEFAULT_ROLE_ABILITIES } from "./presets";

/**
 * Seeds the org_abilities table with default role rules for a new org.
 * Called once at org creation. Rules can be customized per org afterwards.
 */
export async function seedOrgAbilities(orgId: string): Promise<void> {
  for (const [role, rules] of Object.entries(DEFAULT_ROLE_ABILITIES)) {
    await db.insert(orgAbilities).values(
      rules.map((rule) => ({
        orgId,
        role,
        action: rule.action,
        subject: rule.subject,
        inverted: rule.inverted ?? false,
      })),
    );
  }
}
