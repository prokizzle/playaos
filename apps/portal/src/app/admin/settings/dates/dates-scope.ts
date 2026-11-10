import { importantDatesScopeCondition } from "@playa-os/portal-data/dates/important-dates-scope";
import type { SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The important dates a rendered scope owns (ADR-132). Shared by the page read and every by-id write
 * so a token for one event can never reach another event's (or the annual path's) dates. The rule
 * itself lives in `@playa-os/portal-data/dates/important-dates-scope`, shared with the API.
 */
export function dateScopeCondition(orgId: string, scope: RenderableEventScope): SQL {
  return importantDatesScopeCondition(
    orgId,
    scope.kind === "annual"
      ? { kind: "annual", year: scope.year }
      : { kind: "event", eventId: scope.event.id, year: scope.year },
  );
}
