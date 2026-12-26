import { Card, PageHeader } from "@playaos/ui-kit";
import type { Metadata } from "next";
import Link from "next/link";

import { ConfigureNotice, UnavailableNotice } from "@/components/configure-notice";
import { EventCalendar } from "@/components/event-calendar";
import type { CalendarItem } from "@/lib/calendar";
import { chooseEvent, listImportantDates, listPublishedEvents } from "@/lib/camp";
import { formatDay, formatRange } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ event?: string | string[] }> }) {
  const requested = (await searchParams).event;
  const events = await listPublishedEvents();
  if (events.status === "unconfigured")
    return <ConfigureNotice feature="The events calendar" missing={events.missing} />;
  if (events.status === "unavailable") return <UnavailableNotice message={events.message} />;

  const selected = chooseEvent(events.data, typeof requested === "string" ? requested : null);
  const dates = selected ? await listImportantDates(selected.id) : null;
  const items: CalendarItem[] = [
    ...(selected?.startDate
      ? [{ id: selected.id, title: selected.name, start: selected.startDate, end: selected.endDate }]
      : []),
    ...(dates?.status === "ok"
      ? dates.data.map((date) => ({ id: date.id, title: date.title, start: date.date, end: date.endDate }))
      : []),
  ];

  return (
    <div className="space-y-10">
      <PageHeader title="Events" subtitle="Published camp events and the dates that matter for each." />
      {events.data.length === 0 ? <p className="opacity-75">No published events yet. Check back soon.</p> : null}

      {events.data.length > 1 ? (
        <nav aria-label="Events" className="flex flex-wrap gap-2">
          {events.data.map((event) => (
            <Link
              key={event.id}
              href={`/events?event=${encodeURIComponent(event.id)}`}
              aria-current={event.id === selected?.id ? "page" : undefined}
              className={`btn btn-sm ${event.id === selected?.id ? "btn-primary" : "btn-ghost"}`}
            >
              {event.name}
            </Link>
          ))}
        </nav>
      ) : null}

      {selected ? (
        <div className="grid gap-8 lg:grid-cols-[1fr_1.6fr]">
          <Card title={selected.name} subtitle={formatRange(selected.startDate, selected.endDate)}>
            {dates?.status === "unavailable" ? <UnavailableNotice message={dates.message} /> : null}
            {dates?.status === "ok" && dates.data.length === 0 ? (
              <p className="opacity-75">No camp dates announced for this event yet.</p>
            ) : null}
            {dates?.status === "ok" && dates.data.length > 0 ? (
              <ol className="space-y-3">
                {dates.data.map((date) => (
                  <li key={date.id} className="border-primary/40 border-l-2 pl-3">
                    <p className="font-medium">{date.title}</p>
                    <p className="text-sm opacity-70">
                      {date.endDate ? formatRange(date.date, date.endDate) : formatDay(date.date)}
                    </p>
                    {date.description ? <p className="mt-1 text-sm opacity-80">{date.description}</p> : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </Card>
          <EventCalendar items={items} />
        </div>
      ) : null}
    </div>
  );
}
