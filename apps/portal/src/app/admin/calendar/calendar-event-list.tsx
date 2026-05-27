"use client";

import { useState, useTransition } from "react";

import type { GoogleCalendarEvent } from "@playa-os/portal-data/google/calendar";
import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";
import { Calendar, ExternalLink, MapPin, Trash2 } from "lucide-react";

import { deleteEvent, getCalendarEvents } from "./actions";
import { getCalendarEventKind } from "./event-kinds";

interface CalendarEventListProps {
  calendarId: string;
  initialEvents: GoogleCalendarEvent[];
}

export function CalendarEventList({ calendarId, initialEvents }: CalendarEventListProps) {
  const [events, setEvents] = useState(initialEvents);
  const [isPending, startTransition] = useTransition();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function handleDelete(eventId: string) {
    if (!confirm("Delete this event from Google Calendar?")) return;

    setDeletingId(eventId);
    startTransition(async () => {
      const result = await deleteEvent(calendarId, eventId);
      if (result.success) {
        setEvents((prev) => prev.filter((e) => e.id !== eventId));
      }
      setDeletingId(null);
    });
  }

  function handleRefresh() {
    startTransition(async () => {
      const result = await getCalendarEvents(calendarId);
      if (result.success) {
        setEvents(result.data);
      }
    });
  }

  if (events.length === 0) {
    return (
      <div className="rounded-lg bg-base-100 py-12 text-center text-base-content/60 shadow">
        <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
        <p>No events in this date range.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base-content/60 text-sm">{events.length} events</p>
        <Button variant="ghost" size="xs" loading={isPending} onClick={handleRefresh}>
          {isPending ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      {events.map((event) => {
        const eventKind = getCalendarEventKind(event.summary);

        return (
          <div key={event.id} className="card bg-base-100 shadow">
            <div className="card-body gap-2 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{event.summary}</h3>
                    {eventKind === "birthday" && (
                      <span className="badge badge-secondary badge-sm whitespace-nowrap">Birthday</span>
                    )}
                    {eventKind === "travel" && (
                      <span className="badge badge-accent badge-sm whitespace-nowrap">Travel</span>
                    )}
                  </div>
                  {event.description && (
                    <p className="mt-1 line-clamp-2 text-base-content/60 text-sm">{event.description}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {event.htmlLink && (
                    <Button asChild variant="ghost" size="xs" title="Open in Google Calendar">
                      <a
                        href={event.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open in Google Calendar"
                        aria-label={`Open ${event.summary} in Google Calendar`}
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-error"
                    disabled={deletingId === event.id}
                    onClick={() => handleDelete(event.id)}
                    title="Delete event"
                    aria-label={`Delete ${event.summary}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-base-content/60 text-sm">
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {event.isAllDay
                    ? format(parseISO(event.start), "MMM d, yyyy")
                    : `${format(parseISO(event.start), "MMM d, h:mm a")} – ${format(parseISO(event.end), "h:mm a")}`}
                </span>
                {event.location && (
                  <span className="flex items-center gap-1 break-all">
                    <MapPin className="h-3 w-3" />
                    {event.location}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
