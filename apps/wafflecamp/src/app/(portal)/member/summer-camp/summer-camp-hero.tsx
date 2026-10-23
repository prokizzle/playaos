import { Calendar, MapPin, Users } from "lucide-react";

import type { SummerCampEvent } from "./types";

interface SummerCampHeroProps {
  event: SummerCampEvent;
  attendeeCount: number;
}

export function SummerCampHero({ event, attendeeCount }: SummerCampHeroProps) {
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
    <div
      className="relative overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20"
      style={
        event.hero_image_url
          ? {
              backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.3), rgba(0,0,0,0.6)), url(${event.hero_image_url})`,
              backgroundSize: "cover",
              backgroundPosition: "center",
            }
          : undefined
      }
    >
      <div className={`p-8 ${event.hero_image_url ? "text-white" : ""}`}>
        <h1 className="font-bold text-3xl">{event.name}</h1>
        {event.tagline && <p className="mt-1 text-lg opacity-80">{event.tagline}</p>}

        <div className="mt-6 flex flex-wrap gap-4 text-sm">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4" />
            <span>{dateRange}</span>
          </div>

          {event.location && (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              <span>{event.location}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            <span>
              {attendeeCount} confirmed
              {event.max_attendees && ` / ${event.max_attendees} spots`}
            </span>
          </div>
        </div>

        <a href="#rsvp" className="btn btn-primary mt-6">
          RSVP Now
        </a>
      </div>
    </div>
  );
}
