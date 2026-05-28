import { AbilityBuilder, createMongoAbility } from "@casl/ability";

import type { AppAbility } from "./abilities";

type AbilityRule = {
  action: string;
  subject: string;
  conditions?: Record<string, unknown> | null;
  inverted?: boolean;
};

/**
 * Build a CASL ability from a flat list of rules (from org_abilities table).
 * Used server-side in requireOrgContext() and passed to client via serialized rules.
 */
export function buildOrgAbility(_role: string, rules: AbilityRule[]): AppAbility {
  const { can, cannot, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  // Process inverted (cannot) rules first so that allowing (can) rules take precedence.
  // CASL uses last-rule-wins priority, so cannot rules must be registered before can rules.
  const sorted = [...rules].sort((a, b) => (a.inverted ? -1 : 1) - (b.inverted ? -1 : 1));

  for (const rule of sorted) {
    const fn = rule.inverted ? cannot : can;
    if (rule.conditions) {
      // biome-ignore lint/suspicious/noExplicitAny: CASL accepts string subjects at runtime
      fn(rule.action as any, rule.subject as any, rule.conditions);
    } else {
      // biome-ignore lint/suspicious/noExplicitAny: CASL accepts string subjects at runtime
      fn(rule.action as any, rule.subject as any);
    }
  }

  return build();
}
