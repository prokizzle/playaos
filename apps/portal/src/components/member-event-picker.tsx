import { Button, Card } from "@playaos/ui-kit";

import { EventContextRouteRefresh } from "./event-context-route-refresh";

interface MemberEventOption {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
}

const DEFAULT_ACTION = "/member/dashboard";

/** Same-origin path only: a protocol-relative `//host` would submit the form cross-origin. */
function sameOriginAction(action: string): string {
  return action.startsWith("/") && !action.startsWith("//") && !action.startsWith("/\\") ? action : DEFAULT_ACTION;
}

export function MemberEventPicker({
  events,
  selectedEventId,
  action = DEFAULT_ACTION,
}: {
  events: MemberEventOption[];
  selectedEventId?: string;
  /** Same-origin page the selection submits to; middleware turns its `?eventId=` into the event context. */
  action?: `/${string}`;
}) {
  if (events.length === 0) return <EventContextRouteRefresh />;

  return (
    <>
      <EventContextRouteRefresh />
      <Card title="Your events">
        <form action={sameOriginAction(action)} className="flex flex-wrap items-end gap-3" method="get">
          <label className="form-control min-w-64 flex-1">
            <span className="label-text mb-1">Event context</span>
            <select
              className="select select-bordered w-full"
              defaultValue={selectedEventId ?? ""}
              key={selectedEventId ?? ""}
              name="eventId"
            >
              <option value="">Choose an event</option>
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name} · {event.startDate?.slice(0, 4) ?? "Dates not set"}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="primary">
            Switch event
          </Button>
        </form>
      </Card>
    </>
  );
}
