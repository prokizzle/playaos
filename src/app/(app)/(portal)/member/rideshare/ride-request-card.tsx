"use client";

import { Calendar, Package, Users } from "lucide-react";

interface RideRequest {
  id: string;
  pickupCity: string;
  pickupState: string | null;
  preferredDate: string | null;
  flexibleDates: boolean | null;
  passengersCount: number | null;
  cargoNeeds: string | null;
  notes: string | null;
  passenger: { name: string | null } | null;
}

interface RideRequestCardProps {
  request: RideRequest;
  currentUserId: string;
}

const cargoLabels: Record<string, string> = {
  none: "No cargo",
  small: "Small items",
  medium: "Medium cargo",
  large: "Large cargo",
};

export function RideRequestCard({ request, currentUserId: _currentUserId }: RideRequestCardProps) {
  return (
    <div className="card border bg-base-100">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold">
              {request.pickupCity}
              {request.pickupState && `, ${request.pickupState}`}
            </h3>
            <p className="text-base-content/60 text-sm">→ Black Rock City</p>
          </div>
          {request.flexibleDates && <span className="badge badge-outline text-xs">Flexible</span>}
        </div>

        <div className="space-y-2 text-sm">
          {request.preferredDate && (
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-base-content/60" />
              <span>
                {new Date(request.preferredDate).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
                {request.flexibleDates && " (flexible)"}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-base-content/60" />
            <span>
              {request.passengersCount || 1} {(request.passengersCount || 1) === 1 ? "passenger" : "passengers"}
            </span>
          </div>

          {request.cargoNeeds && request.cargoNeeds !== "none" && (
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-base-content/60" />
              <span>{cargoLabels[request.cargoNeeds] || request.cargoNeeds}</span>
            </div>
          )}
        </div>

        {request.notes && <p className="mt-2 border-t pt-2 text-base-content/60 text-sm">{request.notes}</p>}

        <div className="card-actions mt-4">
          <span className="text-base-content/60 text-sm">{request.passenger?.name || "Unknown"}</span>
        </div>
      </div>
    </div>
  );
}
