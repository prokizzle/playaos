import { notFound } from "next/navigation";

import { Card } from "@playaos/ui-kit";

import type { UnrenderableEventScope } from "./admin-scope-unavailable";
import { EventRequiredNotice } from "./event-required-notice";

/**
 * What a member page shows when its request has no scope it can render (ADR-132): an unknown
 * `?eventId=` is a 404, a year with several events asks the member to choose, and a missing or
 * undated year is a camp-setup gap the member cannot fix, so it says to check back.
 */
export function MemberScopeUnavailable({
  scope,
  action,
}: {
  scope: UnrenderableEventScope;
  /** The page the event picker reloads, e.g. "/member/bikes". */
  action: `/${string}`;
}) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return <EventRequiredNotice year={scope.year} candidates={scope.candidates} action={action} />;
  }
  return (
    <Card>
      <p className="text-base-content/60">Your camp hasn't set up this year yet. Check back soon.</p>
    </Card>
  );
}
