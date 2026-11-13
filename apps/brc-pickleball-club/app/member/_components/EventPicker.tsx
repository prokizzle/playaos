import type { EventSummary } from "@playaos/api-client";

function eventDates(event: EventSummary): string | null {
  if (!event.startDate) return null;
  return event.endDate && event.endDate !== event.startDate ? `${event.startDate} – ${event.endDate}` : event.startDate;
}

/**
 * Asks the member which event the portal is for when the camp year has several (playa-0i3qp.11.109).
 * Each choice reloads the current page with `?eventId=` (plus the year the API asked about, so an
 * undated event still resolves), which the proxy then remembers. When the camp's event list could not
 * be read, a notice with a reload link stands in for the choices.
 */
export function EventPicker({ events, year }: { events: EventSummary[] | "unavailable"; year?: number }) {
  if (events === "unavailable") return <EventListUnavailable />;
  const href = (event: EventSummary) =>
    `?eventId=${encodeURIComponent(event.id)}${year === undefined ? "" : `&year=${year}`}`;
  return (
    <section aria-labelledby="event-picker-heading" className="card mx-auto w-full max-w-lg bg-base-100 shadow">
      <div className="card-body gap-4">
        <h1 id="event-picker-heading" className="card-title text-2xl">
          Which event are you here for?
        </h1>
        {events.length === 0 ? (
          <p className="text-base-content/70">No event is open right now. Check back soon.</p>
        ) : (
          <>
            <p className="text-base-content/70">This camp has more than one event. Pick one to continue.</p>
            <ul className="flex flex-col gap-2">
              {events.map((event) => (
                <li key={event.id}>
                  <a
                    href={href(event)}
                    className="btn btn-outline focus-visible:btn-primary h-auto w-full justify-between py-3"
                  >
                    <span>{event.name}</span>
                    {eventDates(event) && <span className="font-normal text-sm opacity-70">{eventDates(event)}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function EventListUnavailable() {
  return (
    <div role="status" className="alert mx-auto w-full max-w-lg">
      <span>We could not load this year&apos;s events. Try again in a moment.</span>
      {/* A plain anchor to the member home with no event in the link: a full reload. */}
      <a href="/member" className="btn btn-sm">
        Reload
      </a>
    </div>
  );
}
