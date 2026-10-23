import { Calendar, MapPin } from "lucide-react";

import type { ItineraryDay } from "./types";

interface EventItineraryProps {
  itinerary: ItineraryDay[];
}

const locationLabels: Record<string, { label: string; className: string }> = {
  yard: { label: "Container Yard", className: "badge-warning" },
  airbnb: { label: "Airbnb", className: "badge-info" },
};

export function EventItinerary({ itinerary }: EventItineraryProps) {
  if (!itinerary || itinerary.length === 0) return null;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Calendar className="h-5 w-5" />
          Schedule
        </h2>

        <div className="space-y-4">
          {itinerary.map((day) => (
            <div key={day.date} className="collapse-arrow collapse border border-base-300 bg-base-100">
              <input type="checkbox" defaultChecked />
              <div className="collapse-title font-medium">{day.label}</div>
              <div className="collapse-content">
                <div className="space-y-3">
                  {day.items.map((item) => (
                    <div key={`${day.date}-${item.time}-${item.title}`} className="flex gap-3 text-sm">
                      <span className="w-20 shrink-0 font-medium text-base-content/60">{item.time}</span>
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span>{item.title}</span>
                          {item.location && locationLabels[item.location] && (
                            <span className={`badge badge-sm ${locationLabels[item.location].className}`}>
                              <MapPin className="mr-1 h-3 w-3" />
                              {locationLabels[item.location].label}
                            </span>
                          )}
                        </div>
                        {item.description && <p className="mt-0.5 text-base-content/50">{item.description}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
