"use client";

import { useState } from "react";

import { Calendar, Car, MapPin, Plus, Trash2, Users } from "lucide-react";

import { addVehicleToCaravan, deleteCaravan, removeVehicleFromCaravan } from "./actions";

interface Vehicle {
  id: string;
  position: number | null;
  rideshareOffer: {
    id: string;
    departureCity: string;
    departureState: string | null;
    seatsTotal: number;
    vehicleDescription: string | null;
    driver: { name: string | null } | null;
  } | null;
}

interface Caravan {
  id: string;
  name: string;
  departureDate: string;
  departureTime: string | null;
  meetingPoint: string | null;
  notes: string | null;
  createdByProfile: { name: string | null } | null;
  caravanVehicles: Vehicle[] | null;
}

interface UnassignedOffer {
  id: string;
  departureCity: string;
  departureState: string | null;
  departureDate: string;
  departureTime: string | null;
  seatsTotal: number;
  vehicleDescription: string | null;
  driver: { name: string | null } | null;
}

interface CaravanCardProps {
  caravan: Caravan;
  unassignedOffers: UnassignedOffer[];
}

export function CaravanCard({ caravan, unassignedOffers }: CaravanCardProps) {
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [loading, setLoading] = useState(false);

  const totalSeats = caravan.caravanVehicles?.reduce((sum, v) => sum + (v.rideshareOffer?.seatsTotal ?? 0), 0) ?? 0;

  async function handleAddVehicle(offerId: string) {
    setLoading(true);
    await addVehicleToCaravan(caravan.id, offerId);
    setLoading(false);
    setShowAddVehicle(false);
  }

  async function handleRemoveVehicle(vehicleId: string) {
    await removeVehicleFromCaravan(vehicleId);
  }

  async function handleDelete() {
    if (confirm("Are you sure you want to delete this caravan?")) {
      await deleteCaravan(caravan.id);
    }
  }

  return (
    <div className="card border bg-base-100">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold text-lg">{caravan.name}</h3>
            <div className="mt-1 flex items-center gap-2 text-base-content/60 text-sm">
              <Calendar className="h-4 w-4" />
              <span>
                {new Date(caravan.departureDate).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
                {caravan.departureTime && ` at ${caravan.departureTime}`}
              </span>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm text-error" onClick={handleDelete}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        {caravan.meetingPoint && (
          <div className="flex items-center gap-2 text-sm">
            <MapPin className="h-4 w-4 text-base-content/60" />
            <span>{caravan.meetingPoint}</span>
          </div>
        )}

        <div className="flex items-center gap-4 text-sm">
          <div className="flex items-center gap-1">
            <Car className="h-4 w-4 text-base-content/60" />
            <span>{caravan.caravanVehicles?.length ?? 0} vehicles</span>
          </div>
          <div className="flex items-center gap-1">
            <Users className="h-4 w-4 text-base-content/60" />
            <span>{totalSeats} seats</span>
          </div>
        </div>

        {caravan.notes && <p className="border-t pt-2 text-base-content/60 text-sm">{caravan.notes}</p>}

        {/* Vehicles in this caravan */}
        {caravan.caravanVehicles && caravan.caravanVehicles.length > 0 && (
          <div className="mt-4 space-y-2">
            <h4 className="font-medium text-sm">Vehicles</h4>
            {caravan.caravanVehicles
              .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
              .map((vehicle) => (
                <div key={vehicle.id} className="flex items-center justify-between rounded bg-base-200 p-2 text-sm">
                  <div>
                    <span className="font-medium">{vehicle.rideshareOffer?.driver?.name ?? "Unknown"}</span>
                    <span className="ml-2 text-base-content/60">
                      {vehicle.rideshareOffer?.departureCity}
                      {vehicle.rideshareOffer?.departureState && `, ${vehicle.rideshareOffer.departureState}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="badge badge-sm">{vehicle.rideshareOffer?.seatsTotal} seats</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs h-6 w-6 p-0"
                      onClick={() => handleRemoveVehicle(vehicle.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {/* Add vehicle */}
        <div className="mt-4">
          {showAddVehicle ? (
            <div className="space-y-2">
              <select
                className="select select-bordered select-sm w-full"
                onChange={(e) => {
                  if (e.target.value) {
                    handleAddVehicle(e.target.value);
                  }
                }}
                disabled={loading}
              >
                <option value="">Select a vehicle to add...</option>
                {unassignedOffers.map((offer) => (
                  <option key={offer.id} value={offer.id}>
                    {offer.driver?.name ?? "Unknown"} - {offer.departureCity}
                    {offer.departureState && `, ${offer.departureState}`} ({offer.seatsTotal} seats)
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowAddVehicle(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setShowAddVehicle(true)}
              disabled={unassignedOffers.length === 0}
            >
              <Plus className="mr-1 h-4 w-4" />
              Add Vehicle
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
