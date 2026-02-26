import { Calendar, MapPin, Wrench } from "lucide-react";

import { AttendeeList } from "./attendee-list";
import { EventItinerary } from "./event-itinerary";
import { EventLinks } from "./event-links";
import { PackingChecklist } from "./packing-checklist";
import { RSVPStatusBanner } from "./rsvp-status-banner";
import { TaskList } from "./task-list";
import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "./types";

interface Task {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  max_signups: number | null;
  estimated_hours: number | null;
  signups: { count: number }[] | null;
}

interface PostSignupViewProps {
  event: SummerCampEvent;
  rsvp: SummerCampRSVP;
  attendees: SummerCampAttendee[];
  tasks: Task[];
  signedUpTaskIds: Set<string>;
  userId: string;
}

export function PostSignupView({ event, rsvp, attendees, tasks, signedUpTaskIds, userId }: PostSignupViewProps) {
  const dateRange = `${new Date(event.start_date).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  })} – ${new Date(event.end_date).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  })}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-bold text-2xl">{event.name}</h1>
        {event.tagline && <p className="text-base-content/60">{event.tagline}</p>}
      </div>

      {/* RSVP Status */}
      <RSVPStatusBanner event={event} rsvp={rsvp} userId={userId} />

      {/* Event Details */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <div className="flex flex-wrap gap-4 text-sm">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-base-content/60" />
              <span>{dateRange}</span>
            </div>
            {event.location && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-base-content/60" />
                <span>{event.location}</span>
              </div>
            )}
          </div>
          {event.description && <p className="mt-4 text-base-content/60">{event.description}</p>}
        </div>
      </div>

      {/* Links */}
      <EventLinks event={event} />

      {/* Itinerary */}
      <EventItinerary itinerary={event.itinerary ?? []} />

      {/* Attendees */}
      <AttendeeList attendees={attendees} />

      {/* Work Tasks */}
      {rsvp.status === "confirmed" && tasks.length > 0 && (
        <div className="card border bg-base-100">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Wrench className="h-5 w-5" />
              Work Tasks
            </h2>
            <p className="mb-4 text-base-content/60 text-sm">
              Sign up for tasks you'd like to help with at the container yard.
            </p>
            <TaskList tasks={tasks} signedUpTaskIds={signedUpTaskIds} userId={userId} />
          </div>
        </div>
      )}

      {/* Packing Checklist */}
      <PackingChecklist packingList={event.packing_list ?? []} eventId={event.id} />
    </div>
  );
}
