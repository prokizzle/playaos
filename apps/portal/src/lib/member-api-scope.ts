import type { EventAccessOperation } from "@playa-os/portal-auth";

import { MEMBER_EVENT_OPTIONS } from "./request-event-context";
import { getRequestEventScope, type RequestEventScope } from "./request-event-scope";

/** The authenticated profile an `/api/member/*` route acts as (`getAuthenticatedUser`). */
export interface MemberApiUser {
  id: string;
  orgId: string;
  role: string | null;
}

/**
 * Resolve an `/api/member/*` request's event scope the way member pages do (ADR-132): an explicit
 * `?eventId=` (forwarded by portal middleware as `x-playaos-event-id`, Bearer requests included)
 * wins; otherwise the configured active camp year, never the server clock. Only published events
 * count for members. Map the result with `apiEventScopeError`.
 */
export function getMemberApiEventScope(
  user: MemberApiUser,
  operation: EventAccessOperation = "read_member_event",
): Promise<RequestEventScope> {
  return getRequestEventScope(
    { orgId: user.orgId, profileId: user.id, role: user.role },
    operation,
    MEMBER_EVENT_OPTIONS,
  );
}
