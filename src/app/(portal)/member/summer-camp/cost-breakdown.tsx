import { DollarSign } from "lucide-react";

import type { SummerCampEvent } from "./types";

interface CostBreakdownProps {
  event: SummerCampEvent;
}

export function CostBreakdown({ event }: CostBreakdownProps) {
  const nights = event.available_nights?.length ?? 0;
  const costPerNight = Number(event.cost_per_night ?? 0);
  const foodCost = Number(event.food_cost_per_person ?? 0);
  const maxTotal = nights * costPerNight + foodCost;

  if (!costPerNight && !foodCost) return null;

  return (
    <div className="card bg-base-200">
      <div className="card-body">
        <h3 className="flex items-center gap-2 font-semibold">
          <DollarSign className="h-5 w-5" />
          Cost Sharing
        </h3>
        <div className="grid gap-2 text-sm">
          {costPerNight > 0 && (
            <div className="flex justify-between">
              <span>Airbnb per night</span>
              <span className="font-medium">${costPerNight.toFixed(2)}</span>
            </div>
          )}
          {foodCost > 0 && (
            <div className="flex justify-between">
              <span>Food contribution</span>
              <span className="font-medium">${foodCost.toFixed(2)}</span>
            </div>
          )}
          {nights > 0 && costPerNight > 0 && (
            <>
              <div className="divider my-1 before:bg-border after:bg-border" />
              <div className="flex justify-between">
                <span>All {nights} nights + food</span>
                <span className="font-medium">${maxTotal.toFixed(2)}</span>
              </div>
              <p className="text-base-content/50 text-xs">
                You only pay for the nights you stay. Day-trip is just the food contribution.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
