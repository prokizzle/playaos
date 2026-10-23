"use client";

import { Calendar, Package, Users } from "lucide-react";

interface RideRequest {
  id: string;
  pickup_city: string;
  pickup_state: string | null;
  preferred_date: string | null;
  flexible_dates: boolean | null;
  passengers_count: number | null;
  cargo_needs: string | null;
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
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold">
              {request.pickup_city}
              {request.pickup_state && `, ${request.pickup_state}`}
            </h3>
            <p className="text-base-content/60 text-sm">→ Black Rock City</p>
          </div>
          {request.flexible_dates && <span className="badge badge-outline text-xs">Flexible</span>}
        </div>

        <div className="space-y-2 text-sm">
          {request.preferred_date && (
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-base-content/60" />
              <span>
                {new Date(request.preferred_date).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
                {request.flexible_dates && " (flexible)"}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-base-content/60" />
            <span>
              {request.passengers_count || 1} {(request.passengers_count || 1) === 1 ? "passenger" : "passengers"}
            </span>
          </div>

          {request.cargo_needs && request.cargo_needs !== "none" && (
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-base-content/60" />
              <span>{cargoLabels[request.cargo_needs] || request.cargo_needs}</span>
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
