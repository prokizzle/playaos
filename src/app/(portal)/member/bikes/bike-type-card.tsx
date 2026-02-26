"use client";

import { useState } from "react";

import { Bike } from "lucide-react";

import { reserveBike } from "./actions";

interface BikeType {
  id: string;
  name: string;
  description: string | null;
  daily_rate: number;
  deposit_amount: number;
}

interface BikeTypeCardProps {
  bikeType: BikeType;
  userId: string;
  hasSignedWaiver: boolean;
}

export function BikeTypeCard({ bikeType, userId, hasSignedWaiver }: BikeTypeCardProps) {
  const [loading, setLoading] = useState(false);

  async function handleReserve() {
    setLoading(true);
    await reserveBike(userId, bikeType.id);
    setLoading(false);
  }

  return (
    <div className="card border bg-base-100">
      <div className="card-body">
        <div className="flex items-center gap-3">
          <div className="rounded-full bg-primary/10 p-3">
            <Bike className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">{bikeType.name}</h3>
            {bikeType.description && <p className="text-base-content/60 text-sm">{bikeType.description}</p>}
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {bikeType.daily_rate > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-base-content/60">Daily Rate</span>
              <span className="font-medium">${bikeType.daily_rate.toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-base-content/60">Refundable Deposit</span>
            <span className="font-medium">${bikeType.deposit_amount.toFixed(2)}</span>
          </div>
        </div>

        <div className="card-actions mt-4">
          <button
            type="button"
            className="btn btn-primary w-full"
            onClick={handleReserve}
            disabled={loading || !hasSignedWaiver}
          >
            {loading ? "Reserving..." : hasSignedWaiver ? "Reserve Bike" : "Sign Waiver First"}
          </button>
        </div>
      </div>
    </div>
  );
}
