"use client";

import { useState } from "react";

import { Calendar, Car, Package, Users } from "lucide-react";

import { requestToJoinRide } from "./actions";

interface RideOffer {
  id: string;
  departure_city: string;
  departure_state: string | null;
  departure_date: string;
  departure_time: string | null;
  destination: string;
  seats_available: number;
  seats_total: number;
  cargo_space: string | null;
  vehicle_description: string | null;
  has_vehicle_pass: boolean | null;
  notes: string | null;
  driver: { name: string | null } | null;
  passengers: { count: number }[] | null;
}

interface RideOfferCardProps {
  offer: RideOffer;
  currentUserId: string;
}

const cargoLabels: Record<string, string> = {
  none: "No cargo space",
  small: "Small items",
  medium: "Medium cargo",
  large: "Large cargo",
};

export function RideOfferCard({ offer, currentUserId }: RideOfferCardProps) {
  const [loading, setLoading] = useState(false);
  const [requested, setRequested] = useState(false);

  const passengerCount = offer.passengers?.[0]?.count || 0;
  const seatsLeft = offer.seats_available - passengerCount;

  async function handleRequestRide() {
    setLoading(true);
    const result = await requestToJoinRide(offer.id, currentUserId);
    setLoading(false);
    if (result.success) {
      setRequested(true);
    }
  }

  return (
    <div className="card border bg-base-100">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold">
              {offer.departure_city}
              {offer.departure_state && `, ${offer.departure_state}`}
            </h3>
            <p className="text-base-content/60 text-sm">→ {offer.destination}</p>
          </div>
          {offer.has_vehicle_pass && <span className="badge badge-secondary text-xs">VP</span>}
        </div>

        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-base-content/60" />
            <span>
              {new Date(offer.departure_date).toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "numeric",
              })}
              {offer.departure_time && ` at ${offer.departure_time}`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-base-content/60" />
            <span>
              {seatsLeft} of {offer.seats_total} seats available
            </span>
          </div>

          {offer.cargo_space && offer.cargo_space !== "none" && (
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-base-content/60" />
              <span>{cargoLabels[offer.cargo_space] || offer.cargo_space}</span>
            </div>
          )}

          {offer.vehicle_description && (
            <div className="flex items-center gap-2">
              <Car className="h-4 w-4 text-base-content/60" />
              <span className="truncate">{offer.vehicle_description}</span>
            </div>
          )}
        </div>

        {offer.notes && <p className="mt-2 border-t pt-2 text-base-content/60 text-sm">{offer.notes}</p>}

        <div className="card-actions mt-4 flex items-center justify-between">
          <span className="text-base-content/60 text-sm">Driver: {offer.driver?.name || "Unknown"}</span>
          {seatsLeft > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleRequestRide}
              disabled={loading || requested}
            >
              {requested ? "Requested" : loading ? "..." : "Request Seat"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
