import { CHECKIN_TYPE_LABELS, type CheckinHistoryEntry, type CheckinType } from "./types";

interface CheckinHistoryProps {
  entries: CheckinHistoryEntry[];
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CheckinHistory({ entries }: CheckinHistoryProps) {
  if (entries.length === 0) {
    return <div className="py-8 text-center text-base-content/60">No check-in history yet</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Member</th>
            <th>Type</th>
            <th>Checked In</th>
            <th className="hidden sm:table-cell">Checked Out</th>
            <th className="hidden md:table-cell">Notes</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td>
                <div className="font-medium text-sm">{entry.name}</div>
              </td>
              <td>
                {entry.type && (
                  <span className="badge badge-ghost badge-sm">
                    {CHECKIN_TYPE_LABELS[entry.type as CheckinType] ?? entry.type}
                  </span>
                )}
              </td>
              <td className="text-sm">{formatDateTime(entry.checkedInAt)}</td>
              <td className="hidden text-sm sm:table-cell">
                {entry.checkedOutAt ? (
                  formatDateTime(entry.checkedOutAt)
                ) : (
                  <span className="badge badge-success badge-sm">Still in camp</span>
                )}
              </td>
              <td className="hidden max-w-xs truncate text-base-content/60 text-sm md:table-cell">
                {entry.notes || "-"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
