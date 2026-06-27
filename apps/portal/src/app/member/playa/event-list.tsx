"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Calendar, Clock, ExternalLink, MapPin, Search, Users } from "lucide-react";

import type { PlayaEvent } from "./actions";

interface EventListProps {
  events: PlayaEvent[];
}

export function EventList({ events }: EventListProps) {
  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState<string>("all");

  // Get unique event types
  const eventTypes = Array.from(
    new Set(events.map((e) => e.event_type?.label).filter((label): label is string => !!label)),
  );

  // Filter events
  const filteredEvents = events.filter((event) => {
    const matchesSearch =
      !search ||
      event.title.toLowerCase().includes(search.toLowerCase()) ||
      event.description?.toLowerCase().includes(search.toLowerCase()) ||
      event.hosted_by_camp?.toLowerCase().includes(search.toLowerCase());

    const matchesType = selectedType === "all" || event.event_type?.label === selectedType;

    return matchesSearch && matchesType;
  });

  // Sort by next occurrence
  const sortedEvents = [...filteredEvents].sort((a, b) => {
    const aTime = a.occurrence_set[0]?.start_time || "";
    const bTime = b.occurrence_set[0]?.start_time || "";
    return aTime.localeCompare(bTime);
  });

  if (events.length === 0) {
    return (
      <div className="py-8 text-center text-base-content/60">
        <Calendar className="mx-auto mb-2 h-12 w-12 opacity-50" />
        <p>No events available yet.</p>
        <p className="text-sm">Events typically become available closer to the event.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap gap-4">
        <div className="form-control">
          <div className="input-group">
            <span>
              <Search className="h-4 w-4" />
            </span>
            <input
              type="text"
              placeholder="Search events..."
              className="input input-bordered input-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <select
          className="select select-bordered select-sm"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
        >
          <option value="all">All Types</option>
          {eventTypes.map((type) => (
            <option key={type} value={type || ""}>
              {type}
            </option>
          ))}
        </select>
        <div className="self-center text-base-content/60 text-sm">{sortedEvents.length} events</div>
      </div>

      {/* Event List */}
      <div className="space-y-3">
        {sortedEvents.slice(0, 50).map((event) => (
          <div key={event.uid} className="card bg-base-100 shadow">
            <div className="card-body p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <h3 className="font-semibold text-lg">{event.title}</h3>
                  {event.event_type?.label && (
                    <span className="badge badge-sm badge-outline">{event.event_type.label}</span>
                  )}
                </div>
                {event.url && (
                  <Button asChild variant="ghost" size="sm">
                    <a href={event.url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </Button>
                )}
              </div>

              {event.description && <p className="line-clamp-2 text-base-content/60 text-sm">{event.description}</p>}

              <div className="mt-2 flex flex-wrap gap-4 text-base-content/60 text-sm">
                {event.hosted_by_camp && (
                  <span className="flex items-center gap-1">
                    <Users className="h-4 w-4" />
                    {event.hosted_by_camp}
                  </span>
                )}
                {event.located_at_art && (
                  <span className="flex items-center gap-1">
                    <MapPin className="h-4 w-4" />
                    {event.located_at_art}
                  </span>
                )}
              </div>

              {event.occurrence_set.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {event.occurrence_set.slice(0, 3).map((occurrence) => (
                    <span key={occurrence.start_time} className="badge badge-ghost text-xs">
                      <Clock className="mr-1 h-3 w-3" />
                      {formatEventTime(occurrence.start_time)}
                    </span>
                  ))}
                  {event.occurrence_set.length > 3 && (
                    <span className="badge badge-ghost text-xs">+{event.occurrence_set.length - 3} more</span>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {sortedEvents.length > 50 && (
        <p className="text-center text-base-content/60 text-sm">Showing first 50 of {sortedEvents.length} events</p>
      )}
    </div>
  );
}

function formatEventTime(isoString: string): string {
  try {
    const date = new Date(isoString);
    return date.toLocaleString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}
