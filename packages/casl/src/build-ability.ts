import { AbilityBuilder, createMongoAbility } from "@casl/ability";

import type { AppAbility, OrgAction, OrgFeature, OrgSubject } from "./abilities";

type AbilityRule = {
  action: string;
  subject: string;
  conditions?: Record<string, unknown> | null;
  inverted?: boolean;
};

type AbilitySubject = OrgFeature | OrgSubject;

/** Narrow CASL `can`/`cannot` so DB string rules cast once at this boundary. */
type AbilityRuleFn = (action: OrgAction, subject: AbilitySubject, conditions?: object) => unknown;

/**
 * Build a CASL ability from a flat list of rules (from org_abilities table).
 * Used server-side in requireOrgContext() and passed to client via serialized rules.
 *
 * Rules arrive as strings from the DB; CASL's typed `can`/`cannot` expect the
 * AppAbility unions. Cast at this boundary so callers don't scatter `as any`.
 */
export function buildOrgAbility(_role: string, rules: AbilityRule[]): AppAbility {
  const { can, cannot, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  // Process inverted (cannot) rules first so that allowing (can) rules take precedence.
  // CASL uses last-rule-wins priority, so cannot rules must be registered before can rules.
  const sorted = [...rules].sort((a, b) => (a.inverted ? -1 : 1) - (b.inverted ? -1 : 1));

  for (const rule of sorted) {
    const fn = (rule.inverted ? cannot : can) as AbilityRuleFn;
    const action = rule.action as OrgAction;
    const subject = rule.subject as AbilitySubject;
    if (rule.conditions) {
      fn(action, subject, rule.conditions);
    } else {
      fn(action, subject);
    }
  }

  return build();
}
