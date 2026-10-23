import { ExternalLink, MapPin, MessageCircle } from "lucide-react";

import type { SummerCampEvent } from "./types";

interface EventLinksProps {
  event: SummerCampEvent;
}

export function EventLinks({ event }: EventLinksProps) {
  const hasLinks = event.directions_url || event.group_chat_url || event.directions_notes;
  if (!hasLinks) return null;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Links</h2>

        <div className="flex flex-wrap gap-3">
          {event.directions_url && (
            <a href={event.directions_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm">
              <MapPin className="h-4 w-4" />
              Directions
              <ExternalLink className="h-3 w-3" />
            </a>
          )}

          {event.group_chat_url && (
            <a href={event.group_chat_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm">
              <MessageCircle className="h-4 w-4" />
              Group Chat
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {event.directions_notes && <p className="mt-2 text-base-content/60 text-sm">{event.directions_notes}</p>}
      </div>
    </div>
  );
}
