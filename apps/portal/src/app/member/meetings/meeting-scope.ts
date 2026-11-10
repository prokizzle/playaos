import { meetingScopeCondition as sharedMeetingScopeCondition } from "@playa-os/db";
import type { SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The member meetings scope for a rendered scope (ADR-132). The rule itself is the shared
 * `meetingScopeCondition` in `@playa-os/db` (playa-0i3qp.11.22), which the admin meetings page and
 * `GET /api/v1/meetings` use too; this only maps the portal's scope onto it.
 */
export function meetingScopeCondition(orgId: string, scope: RenderableEventScope): SQL {
  return sharedMeetingScopeCondition(
    orgId,
    scope.kind === "annual" ? { kind: "annual", year: scope.year } : { kind: "event", eventId: scope.event.id },
  );
}
