import { emailBroadcasts } from "@playa-os/db/schema";
import { and, eq, isNull, or, type SQL } from "drizzle-orm";

import type { EmailAudienceScope } from "./admin-recipients";

/**
 * The broadcasts a resolved scope lists (ADR-132). An event lists its own broadcasts plus the
 * year's unscoped ones (camp-wide segment sends and broadcasts sent before events existed); another
 * event's broadcasts never match. The annual path lists the year's broadcasts. Callers add the
 * `orgId` filter.
 */
export function broadcastScopeCondition(scope: EmailAudienceScope): SQL {
  const { year, eventId } = scope;
  return (
    eventId
      ? or(eq(emailBroadcasts.eventId, eventId), and(isNull(emailBroadcasts.eventId), eq(emailBroadcasts.year, year)))
      : eq(emailBroadcasts.year, year)
  ) as SQL;
}
