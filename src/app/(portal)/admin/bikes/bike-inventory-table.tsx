"use client";

interface BikeInventoryItem {
  id: string;
  bikeId: string;
  status: string;
  notes: string | null;
  bikeType: { name: string } | null;
  currentRenter: { name: string | null } | null;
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
      <div className="py-8 text-center text-base-content/60">No bikes in inventory. Add bikes to get started.</div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Bike ID</th>
            <th>Type</th>
            <th>Status</th>
            <th>Current Renter</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {inventory.map((bike) => (
            <tr key={bike.id}>
              <td className="font-bold font-mono">{bike.bikeId}</td>
              <td>{bike.bikeType?.name ?? "Unknown"}</td>
              <td>
                <span className={`badge ${statusColors[bike.status] || ""}`}>{bike.status}</span>
              </td>
              <td>{bike.currentRenter?.name ?? "—"}</td>
              <td className="max-w-[200px] truncate text-base-content/60 text-sm">{bike.notes ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
