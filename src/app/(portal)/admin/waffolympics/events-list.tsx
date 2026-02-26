"use client";

import { useState } from "react";

import { Clock, MapPin, Plus, Trash2 } from "lucide-react";

import { createEvent, deleteEvent } from "./actions";

interface Event {
  id: string;
  name: string;
  description: string | null;
  scoring_type: string | null;
  max_score: number | null;
  scheduled_time: string | null;
  location: string | null;
}

interface EventsListProps {
  events: Event[];
}

const scoringTypes = ["points", "time", "distance", "ranked"] as const;

export function EventsList({ events }: EventsListProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleCreateEvent(formData: FormData) {
    setLoading(true);
    await createEvent(formData);
    setLoading(false);
    setShowAddForm(false);
  }

  async function handleDeleteEvent(eventId: string) {
    if (!confirm("Delete this event?")) return;
    setLoading(true);
    await deleteEvent(eventId);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      {/* Add Event Button */}
      <button type="button" onClick={() => setShowAddForm(!showAddForm)} className="btn btn-primary gap-2">
        <Plus className="h-4 w-4" />
        Create Event
      </button>

      {/* Add Event Form */}
      {showAddForm && (
        <div className="card bg-base-200">
          <div className="card-body">
            <h3 className="card-title">New Event</h3>
            <form action={handleCreateEvent} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="event-name">
                    Event Name
                  </label>
                  <input
                    id="event-name"
                    name="name"
                    placeholder="Waffle Relay Race"
                    required
                    className="input input-bordered w-full"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="event-scoring-type">
                    Scoring Type
                  </label>
                  <select id="event-scoring-type" name="scoring_type" className="select select-bordered w-full">
                    {scoringTypes.map((type) => (
                      <option key={type} value={type}>
                        {type.charAt(0).toUpperCase() + type.slice(1)}
                      </option>
                    ))}
                  </select>
                </fieldset>
              </div>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="event-description">
                  Description
                </label>
                <textarea
                  id="event-description"
                  name="description"
                  placeholder="Event rules and details..."
                  rows={2}
                  className="textarea textarea-bordered w-full"
                />
              </fieldset>

              <div className="grid gap-4 md:grid-cols-3">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="event-max-score">
                    Max Score
                  </label>
                  <input
                    id="event-max-score"
                    type="number"
                    name="max_score"
                    placeholder="100"
                    className="input input-bordered w-full"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="event-scheduled-time">
                    Scheduled Time
                  </label>
                  <input
                    id="event-scheduled-time"
                    type="datetime-local"
                    name="scheduled_time"
                    className="input input-bordered w-full"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="event-location">
                    Location
                  </label>
                  <input
                    id="event-location"
                    name="location"
                    placeholder="Main Stage"
                    className="input input-bordered w-full"
                  />
                </fieldset>
              </div>

              <div className="flex gap-2">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? "Creating..." : "Create Event"}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => setShowAddForm(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Events List */}
      {events.length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center text-base-content/60">
            <p>No events created yet.</p>
            <p className="text-sm">Create events to plan the schedule.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {events.map((event) => (
            <div key={event.id} className="card border bg-base-100">
              <div className="card-body">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="card-title text-lg">{event.name}</h3>
                    <div className="mt-1 flex flex-wrap gap-2 text-base-content/60 text-sm">
                      <span className="badge badge-ghost badge-sm">{event.scoring_type}</span>
                      {event.scheduled_time && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(event.scheduled_time).toLocaleString()}
                        </span>
                      )}
                      {event.location && (
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {event.location}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(event.id)}
                    className="btn btn-ghost btn-xs text-error"
                    disabled={loading}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {event.description && <p className="mt-2 text-base-content/60 text-sm">{event.description}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
