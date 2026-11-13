import { headers } from "next/headers";

import { type EventAccessOperation, resolveEventContextAccess } from "@playa-os/portal-auth";
import { resolveEventScope } from "@playa-os/portal-data/org/event-scope";

import { MEMBER_EVENT_OPTIONS } from "./request-event-context";
import { getRequestEventScope, type RequestEventScope } from "./request-event-scope";

/** The authenticated profile an `/api/member/*` route acts as (`getAuthenticatedUser`). */
export interface MemberApiUser {
  id: string;
  orgId: string;
  role: string | null;
}

/**
 * Resolve an `/api/member/*` request's event scope (ADR-132) from the `x-playaos-event-id` header
 * portal middleware forwards: an explicit `?eventId=` (Bearer requests included), else, on a GET or
 * HEAD only, the browser's remembered event cookie. With no header, the configured active camp
 * year, never the server clock. A write never reads the cookie (playa-0i3qp.11.136): the middleware
 * drops that fallback for non-GET /api/member/* requests. Only published events count for members.
 * Map the result with `apiEventScopeError`.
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

/** The notice a member page shows when the configured year has no event open to this member. */
export interface MemberScopeNotice {
  code: "EVENT_REQUIRED";
  year: number;
  candidates: [];
}

/**
 * The configured year resolves to events, but none this member may use (no member-visible
 * participation): the web member pages render the profile shell with an EventRequiredNotice, not an
 * error (playa-0i3qp.11.2.61). Null for any other scope. A year with real candidates stays 409, and
 * an explicit `?eventId=` stays 404, as on the web.
 */
export function memberScopeNotice(scope: RequestEventScope): MemberScopeNotice | null {
  if (scope.kind !== "event_required" || scope.candidates.length > 0) return null;
  return { code: "EVENT_REQUIRED", year: scope.year, candidates: [] };
}

/** The event a refused write scope was for, when exactly one is known. */
async function refusedScopeEventId(user: MemberApiUser, scope: RequestEventScope): Promise<string | null> {
  // An explicit `?eventId=` the actor could not use for the write.
  if (scope.kind === "event_not_found") return (await headers()).get("x-playaos-event-id");
  // The configured year's single event was not usable. Several candidates name no one event.
  if (scope.kind === "event_required" && scope.candidates.length === 0) {
    const resolution = await resolveEventScope({ orgId: user.orgId, year: scope.year });
    return resolution.status === "event" ? resolution.event.id : null;
  }
  return null;
}

/**
 * Whether a member write was refused only because its event is archived (ADR-132). The write
 * operations admit only published events, so an archived one is refused while the scope resolves,
 * before `assertEventWritable` could report it read-only. This reruns the tenant-scoped access check
 * with `read_own`, which admits an archived event the member takes part in. It never grants access:
 * it runs only after the scope was refused, and the caller still writes nothing.
 */
export async function isRefusedForArchivedEvent(user: MemberApiUser, scope: RequestEventScope): Promise<boolean> {
  const eventId = await refusedScopeEventId(user, scope);
  if (!eventId) return false;
  const access = await resolveEventContextAccess(
    { orgId: user.orgId, profileId: user.id, role: user.role },
    { eventId, source: "url" },
    "read_own",
  );
  return access.status === "allowed" && access.event.status === "archived";
}
