"use client";

import { useState, useTransition } from "react";

import { format, parseISO } from "date-fns";
import { Calendar, ExternalLink, MapPin, Trash2 } from "lucide-react";

import type { Result } from "@/lib/errors/result";
import type { GoogleCalendarEvent } from "@/lib/google/calendar";

export interface CalendarEventListActions {
  getCalendarEvents: (
    calendarId: string,
    startDate?: string,
    endDate?: string,
  ) => Promise<Result<GoogleCalendarEvent[]>>;
  deleteEvent: (calendarId: string, eventId: string) => Promise<Result<void>>;
}

interface CalendarEventListProps {
  calendarId: string;
  initialEvents: GoogleCalendarEvent[];
  actions: CalendarEventListActions;
}

export function CalendarEventList({ calendarId, initialEvents, actions }: CalendarEventListProps) {
  const [events, setEvents] = useState(initialEvents);
  const [isPending, startTransition] = useTransition();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function handleDelete(eventId: string) {
    if (!confirm("Delete this event from Google Calendar?")) return;

    setDeletingId(eventId);
    startTransition(async () => {
      const result = await actions.deleteEvent(calendarId, eventId);
      if (result.success) {
        setEvents((prev) => prev.filter((e) => e.id !== eventId));
      }
      setDeletingId(null);
    });
  }

  function handleRefresh() {
    startTransition(async () => {
      const result = await actions.getCalendarEvents(calendarId);
      if (result.success) {
        setEvents(result.data);
      }
    });
  }

  if (events.length === 0) {
    return (
      <div className="rounded-lg border py-12 text-center text-base-content/60">
        <Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" />
        <p>No events in this date range.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-base-content/60 text-sm">{events.length} events</p>
        <button type="button" onClick={handleRefresh} disabled={isPending} className="btn btn-ghost btn-xs">
          {isPending ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {events.map((event) => (
        <div key={event.id} className="card bg-base-100 shadow">
          <div className="card-body gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold">{event.summary}</h3>
                  {event.summary.startsWith("🎂") && <span className="badge badge-secondary badge-sm">Birthday</span>}
                  {(event.summary.startsWith("🚗") || event.summary.startsWith("👋")) && (
                    <span className="badge badge-accent badge-sm">Travel</span>
                  )}
                </div>
                {event.description && (
                  <p className="mt-1 line-clamp-2 text-base-content/60 text-sm">{event.description}</p>
                )}
              </div>
              <div className="flex items-center gap-1">
                {event.htmlLink && (
                  <a
                    href={event.htmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-xs"
                    title="Open in Google Calendar"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(event.id)}
                  disabled={deletingId === event.id}
                  className="btn btn-ghost btn-xs text-error"
                  title="Delete event"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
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
                <span className="flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  {event.location}
                </span>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
