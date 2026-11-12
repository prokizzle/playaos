import { adminTeamScopeCondition, adminTeamScopeOf } from "@playa-os/db/queries";
import type { SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The admin teams a rendered scope owns (ADR-132). Shared by the page read and every by-id write so
 * a token for one event can never reach another event's (or the annual path's) teams. The rule
 * lives in `adminTeamScopeCondition` (`@playa-os/db`), which every team-name read also uses
 * (playa-0i3qp.11.2.66), so the settings page, the directory and the gates agree on a scope's teams.
 *
 * Callers still add `eq(adminTeams.orgId, orgId)` themselves; this predicate only narrows by scope.
 */
export function teamScopeCondition(orgId: string, scope: RenderableEventScope): SQL {
  return adminTeamScopeCondition(orgId, adminTeamScopeOf(scope));
}
