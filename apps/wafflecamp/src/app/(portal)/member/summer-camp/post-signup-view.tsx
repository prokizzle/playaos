import { Calendar, MapPin } from "lucide-react";

import { cancelRSVP, submitRSVP } from "./actions";
import { AttendeeList } from "./attendee-list";
import { EventItinerary } from "./event-itinerary";
import { EventLinks } from "./event-links";
import { PackingChecklist } from "./packing-checklist";
import { RSVPStatusBanner } from "./rsvp-status-banner";
import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "./types";

interface PostSignupViewProps {
  event: SummerCampEvent;
  rsvp: SummerCampRSVP;
  attendees: SummerCampAttendee[];
}

export const PostSignupView = ({ event, rsvp, attendees }: PostSignupViewProps) => {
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
      <RSVPStatusBanner event={event} rsvp={rsvp} rsvpActions={{ submitRSVP, cancelRSVP }} />

      {/* Event Details */}
      <div className="card bg-base-100 shadow">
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

      {/* Packing Checklist */}
      <PackingChecklist packingList={event.packing_list ?? []} eventId={event.id} />
    </div>
  );
};
