import { notFound } from "next/navigation";

import { Card } from "@playaos/ui-kit";

import type { MemberRequestEventScope } from "@/lib/request-event-scope";

import { EventRequiredNotice } from "./event-required-notice";
import { YearNotCurrentNotice } from "./year-not-current-notice";

export type UnrenderableMemberEventScope = Exclude<MemberRequestEventScope, { kind: "event" | "annual" }>;

/**
 * What a member page shows when its request has no scope it can render (ADR-132): an unknown
 * `?eventId=` is a 404, a year with several events asks the member to choose, and a missing or
 * undated year is a camp-setup gap the member cannot fix, so it says to check back. A link for
 * another camp year says so and links to the current one (playa-0i3qp.11.124).
 */
export function MemberScopeUnavailable({
  scope,
  action,
}: {
  scope: UnrenderableMemberEventScope;
  /** The page the event picker reloads, e.g. "/member/bikes". */
  action: `/${string}`;
}) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return <EventRequiredNotice year={scope.year} candidates={scope.candidates} action={action} />;
  }
  if (scope.kind === "year_not_current") {
    return <YearNotCurrentNotice year={scope.year} configuredYear={scope.configuredYear} action={action} />;
  }
  return (
    <Card>
      <p className="text-base-content/60">Your camp hasn't set up this year yet. Check back soon.</p>
    </Card>
  );
}
