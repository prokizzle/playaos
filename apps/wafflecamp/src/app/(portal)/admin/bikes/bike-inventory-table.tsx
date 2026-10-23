"use client";

import { EmptyState } from "@/components/empty-state";

interface BikeInventoryItem {
  id: string;
  bike_id: string;
  status: string;
  notes: string | null;
  bike_type: { name: string } | null;
  current_renter: { name: string | null } | null;
}

interface BikeInventoryTableProps {
  inventory: BikeInventoryItem[];
}

const statusColors: Record<string, string> = {
  available: "badge-success",
  rented: "badge-warning",
  maintenance: "badge-error",
  retired: "badge-neutral",
};

export function BikeInventoryTable({ inventory }: BikeInventoryTableProps) {
  if (inventory.length === 0) {
    return (
      <EmptyState
        emoji="🚲"
        title="No bikes in inventory yet"
        description="Add bikes above to start tracking rentals."
      />
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Bike ID</th>
            <th className="hidden sm:table-cell">Type</th>
            <th>Status</th>
            <th className="hidden sm:table-cell">Current Renter</th>
            <th className="hidden md:table-cell">Notes</th>
          </tr>
        </thead>
        <tbody>
          {inventory.map((bike) => (
            <tr key={bike.id}>
              <td className="font-bold font-mono">
                <div>{bike.bike_id}</div>
                <div className="font-normal text-base-content/50 text-xs sm:hidden">
                  {bike.bike_type?.name ?? "Unknown"}
                </div>
              </td>
              <td className="hidden sm:table-cell">{bike.bike_type?.name ?? "Unknown"}</td>
              <td>
                <span className={`badge ${statusColors[bike.status] || ""}`}>{bike.status}</span>
              </td>
              <td className="hidden sm:table-cell">{bike.current_renter?.name ?? "—"}</td>
              <td className="hidden max-w-[200px] truncate text-base-content/60 text-sm md:table-cell">
                {bike.notes ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
