"use client";

import { useState } from "react";

import { checkoutBike } from "./actions";

interface Rental {
  id: string;
  member: { name: string | null; email: string | null } | null;
  bikeType: { name: string } | null;
  depositAmount: string | null;
  createdAt: string | null;
}

interface InventoryItem {
  id: string;
  bikeId: string;
  status: string;
  bikeType: { name: string } | null;
}

interface RentalQueueProps {
  rentals: Rental[];
  inventory: InventoryItem[];
}

export function RentalQueue({ rentals, inventory }: RentalQueueProps) {
  const [selectedBikes, setSelectedBikes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<string | null>(null);

  // Get available bikes for each rental's type
  const getAvailableBikes = (bikeTypeName: string | undefined) => {
    if (!bikeTypeName) return [];
    return inventory.filter((bike) => bike.status === "available" && bike.bikeType?.name === bikeTypeName);
  };

  async function handleCheckout(rentalId: string) {
    const bikeId = selectedBikes[rentalId];
    if (!bikeId) return;

    setLoading(rentalId);
    await checkoutBike(rentalId, bikeId);
    setLoading(null);
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table min-w-[720px]">
        <thead>
          <tr>
            <th className="whitespace-nowrap">Member</th>
            <th className="whitespace-nowrap">Bike Type</th>
            <th className="whitespace-nowrap">Deposit</th>
            <th className="whitespace-nowrap">Reserved</th>
            <th className="whitespace-nowrap">Assign Bike</th>
            <th className="whitespace-nowrap">Action</th>
          </tr>
        </thead>
        <tbody>
          {rentals.map((rental) => {
            const availableBikes = getAvailableBikes(rental.bikeType?.name);
            return (
              <tr key={rental.id}>
                <td>
                  <div>
                    <div className="font-medium">{rental.member?.name}</div>
                    <div className="text-base-content/60 text-xs">{rental.member?.email}</div>
                  </div>
                </td>
                <td>{rental.bikeType?.name}</td>
                <td className="whitespace-nowrap">
                  ${rental.depositAmount ? Number(rental.depositAmount).toFixed(2) : "0.00"}
                </td>
                <td>
                  <span className="whitespace-nowrap">
                    {rental.createdAt
                      ? new Date(rental.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        })
                      : "—"}
                  </span>
                </td>
                <td>
                  <select
                    className="select select-bordered select-sm w-full max-w-[120px] bg-base-200"
                    value={selectedBikes[rental.id] || ""}
                    onChange={(e) =>
                      setSelectedBikes((prev) => ({
                        ...prev,
                        [rental.id]: e.target.value,
                      }))
                    }
                  >
                    <option value="">Select bike...</option>
                    {availableBikes.map((bike) => (
                      <option key={bike.id} value={bike.id}>
                        {bike.bikeId}
                      </option>
                    ))}
                  </select>
                  {availableBikes.length === 0 && <p className="mt-1 text-error text-xs">No bikes available</p>}
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm whitespace-nowrap"
                    onClick={() => handleCheckout(rental.id)}
                    disabled={!selectedBikes[rental.id] || loading === rental.id}
                  >
                    {loading === rental.id ? "..." : "Check Out"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
