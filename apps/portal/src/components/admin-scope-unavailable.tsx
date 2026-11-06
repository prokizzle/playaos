import { notFound } from "next/navigation";

import { Card } from "@playaos/ui-kit";

import type { RequestEventScope } from "@/lib/request-event-scope";

import { EventRequiredNotice } from "./event-required-notice";

export type UnrenderableEventScope = Exclude<RequestEventScope, { kind: "event" | "annual" }>;

/**
 * What an admin page shows when its request has no scope it can render (ADR-132): an unknown
 * `?eventId=` is a 404, a year with several events asks the admin to choose, and a missing or
 * undated year says what to set. `feature` completes "…to enable <feature>."
 */
export function AdminScopeUnavailable({
  scope,
  action,
  feature,
}: {
  scope: UnrenderableEventScope;
  /** The page the event picker reloads, e.g. "/admin/tasks". */
  action: `/${string}`;
  feature: string;
}) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return <EventRequiredNotice year={scope.year} candidates={scope.candidates} action={action} />;
  }
  return (
    <Card>
      <p className="text-base-content/60">
        {scope.reason === "undated_event"
          ? `This event has no dates or camp year — set its dates to enable ${feature}.`
          : `No active camp year — set one in Bookkeeping to enable ${feature}.`}
      </p>
    </Card>
  );
}
