import { Card } from "@playaos/ui-kit";

import type { EventScopeCandidate } from "@/lib/request-event-scope";

import { MemberEventPicker } from "./member-event-picker";

/**
 * Shown when a page's year matches more than one event (ADR-132 `event_required`). The page
 * never picks one: the actor chooses, and the picker submits `?eventId=` back to `action`.
 */
export function EventRequiredNotice({
  year,
  candidates,
  action,
}: {
  year: number;
  candidates: EventScopeCandidate[];
  /** The page to reload with the chosen event, e.g. "/member/pay-dues". */
  action: `/${string}`;
}) {
  return (
    <div className="space-y-4">
      <Card title="Choose an event">
        {candidates.length > 0 ? (
          <p>{year} has more than one event. Choose the event this page is for.</p>
        ) : (
          <p>{year} has no event available to you here. Ask a camp organizer if you expected one.</p>
        )}
      </Card>
      {candidates.length > 0 && <MemberEventPicker action={action} events={candidates} />}
    </div>
  );
}
