"use client";

import { useMemo, useState } from "react";

import { Button } from "@playaos/ui-kit";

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

  // Pre-group available bikes by type-name once. Avoids the O(rentals×inventory)
  // filter that re-ran for every row on every render.
  const availableByType = useMemo(() => {
    const map = new Map<string, InventoryItem[]>();
    for (const bike of inventory) {
      if (bike.status !== "available") continue;
      const name = bike.bikeType?.name;
      if (!name) continue;
      const arr = map.get(name) ?? [];
      arr.push(bike);
      map.set(name, arr);
    }
    return map;
  }, [inventory]);

  async function handleCheckout(rentalId: string) {
    const bikeId = selectedBikes[rentalId];
    if (!bikeId) return;

    setLoading(rentalId);
    try {
      await checkoutBike(rentalId, bikeId);
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table min-w-[720px]">
        <thead>
          <tr>
            <th className="whitespace-nowrap">Member</th>
            <th className="whitespace-nowrap">Bike Type</th>
            <th className="hidden whitespace-nowrap md:table-cell">Deposit</th>
            <th className="hidden whitespace-nowrap sm:table-cell">Reserved</th>
            <th className="whitespace-nowrap">Assign Bike</th>
            <th className="whitespace-nowrap">Action</th>
          </tr>
        </thead>
        <tbody>
          {rentals.map((rental) => {
            const availableBikes = rental.bikeType?.name ? (availableByType.get(rental.bikeType.name) ?? []) : [];
            const selectId = `assign-bike-${rental.id}`;
            return (
              <tr key={rental.id}>
                <td>
                  <div>
                    <div className="font-medium">{rental.member?.name}</div>
                    <div className="text-base-content/60 text-xs">{rental.member?.email ?? "No email on file"}</div>
                  </div>
                </td>
                <td>{rental.bikeType?.name}</td>
                <td className="hidden whitespace-nowrap md:table-cell">
                  ${rental.depositAmount ? Number(rental.depositAmount).toFixed(2) : "0.00"}
                </td>
                <td className="hidden sm:table-cell">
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
                  <label htmlFor={selectId} className="sr-only">
                    Assign bike for {rental.member?.name ?? "member"}
                  </label>
                  <select
                    id={selectId}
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
                  <Button
                    variant="primary"
                    size="sm"
                    className="whitespace-nowrap"
                    disabled={!selectedBikes[rental.id] || loading === rental.id}
                    onClick={() => handleCheckout(rental.id)}
                  >
                    {loading === rental.id ? "..." : "Check Out"}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
