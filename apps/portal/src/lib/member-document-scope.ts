import {
  memberDocumentScope as resolvedMemberDocumentScope,
  memberRequiredDocumentScope as resolvedMemberRequiredDocumentScope,
} from "@playa-os/portal-data/documents/member-document-scope";
import type { SQL } from "drizzle-orm";

import type { RenderableEventScope } from "./request-event-scope";

/**
 * The documents a member sees as current for a rendered scope. The rule lives in portal-data
 * (`memberDocumentScope`) so the v1 member bootstrap and mobile dashboard apply the same one.
 */
export function memberDocumentScope(scope: RenderableEventScope): SQL {
  return resolvedMemberDocumentScope(resolvedScope(scope));
}

/**
 * The documents a member must sign for a rendered scope (`memberRequiredDocumentScope`): on an event,
 * the year's event-less documents count only for a member with an application to the event.
 */
export function memberRequiredDocumentScope(orgId: string, profileId: string, scope: RenderableEventScope): SQL {
  return resolvedMemberRequiredDocumentScope(orgId, profileId, resolvedScope(scope));
}

function resolvedScope(scope: RenderableEventScope) {
  return scope.kind === "event" ? { kind: "event" as const, eventId: scope.event.id, year: scope.year } : scope;
}
