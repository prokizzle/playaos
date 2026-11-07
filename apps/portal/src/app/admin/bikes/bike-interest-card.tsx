import type { BikeInterestRow } from "@playa-os/portal-data/dustjunkie/reservations";
import { Card } from "@playaos/ui-kit";

const BIKE_TYPE_LABELS: Record<string, string> = { ebike: "E-bike", pedal: "Pedal" };

const preferenceLabel = (preference: string | null): string =>
  preference ? (BIKE_TYPE_LABELS[preference] ?? preference) : "—";

interface BikeInterestCardProps {
  /** The event name or the annual year, shown in the card title. */
  scopeLabel: string;
  interested: BikeInterestRow[];
}

/**
 * Members of the scope who said they want a bike but hold no active rental in it yet (read-only).
 * The caller passes rows already narrowed to that set.
 */
export function BikeInterestCard({ scopeLabel, interested }: BikeInterestCardProps) {
  return (
    <Card noPadding title={`Interested, no reservation yet (${scopeLabel})`}>
      {interested.length === 0 ? (
        <p className="p-4 text-base-content/60 text-sm">Everyone who asked for a bike has a reservation.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Preference</th>
                <th>Arrival</th>
              </tr>
            </thead>
            <tbody>
              {interested.map((row) => (
                <tr key={row.userId}>
                  <td>
                    <div className="font-medium">{row.profiles?.name ?? "Unknown"}</div>
                    <div className="text-base-content/60 text-xs">{row.profiles?.email ?? "No email on file"}</div>
                  </td>
                  <td>{preferenceLabel(row.bikeTypePreference)}</td>
                  <td>{row.arrivalDate ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
