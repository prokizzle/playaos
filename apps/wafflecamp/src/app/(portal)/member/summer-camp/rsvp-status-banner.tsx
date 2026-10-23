"use client";

import { useState } from "react";

import { CheckCircle, Clock, DollarSign, Pencil } from "lucide-react";

import { RSVPForm, type RSVPFormActions } from "./rsvp-form";
import type { SummerCampEvent, SummerCampRSVP } from "./types";

interface RSVPStatusBannerProps {
  event: SummerCampEvent;
  rsvp: SummerCampRSVP;
  rsvpActions: RSVPFormActions;
}

export function RSVPStatusBanner({ event, rsvp, rsvpActions }: RSVPStatusBannerProps) {
  const [editing, setEditing] = useState(false);

  const isConfirmed = rsvp.status === "confirmed";
  const nights = rsvp.nights_attending ?? [];
  const costPerNight = Number(event.cost_per_night ?? 0);
  const foodCost = Number(event.food_cost_per_person ?? 0);
  const totalOwed = rsvp.is_day_trip_only ? foodCost : nights.length * costPerNight + foodCost;
  const amountPaid = Number(rsvp.amount_paid ?? 0);

  const nightsLabel = rsvp.is_day_trip_only
    ? "Day trip"
    : nights.length > 0
      ? nights.map((n) => new Date(`${n}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" })).join(", ")
      : "No nights selected";

  if (editing) {
    return (
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="card-title">Edit RSVP</h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          <RSVPForm event={event} existingRsvp={rsvp} actions={rsvpActions} />
        </div>
      </div>
    );
  }

  return (
    <div className={`card ${isConfirmed ? "border-success bg-success/10" : "border-warning bg-warning/10"} border`}>
      <div className="card-body">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isConfirmed ? (
              <CheckCircle className="h-5 w-5 text-success" />
            ) : (
              <Clock className="h-5 w-5 text-warning" />
            )}
            <h2 className="font-bold text-lg">{isConfirmed ? "You're in!" : "RSVP Pending"}</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" />
            Edit
          </button>
        </div>

        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div>
            <span className="text-base-content/60">Staying: </span>
            <span className="font-medium">{nightsLabel}</span>
          </div>
          {totalOwed > 0 && (
            <div className="flex items-center gap-1">
              <DollarSign className="h-3 w-3 text-base-content/60" />
              <span className="text-base-content/60">Owed: </span>
              <span className="font-medium">${totalOwed.toFixed(2)}</span>
              {amountPaid > 0 && <span className="text-success"> (${amountPaid.toFixed(2)} paid)</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
