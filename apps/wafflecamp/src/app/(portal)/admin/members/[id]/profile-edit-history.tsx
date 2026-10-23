import { History } from "lucide-react";

interface EditLogEntry {
  id: string;
  editorName: string;
  changes: Record<string, { from: unknown; to: unknown }>;
  createdAt: string | null;
}

interface ProfileEditHistoryProps {
  logs: EditLogEntry[];
}

function formatValue(val: unknown): string {
  if (val === null || val === undefined) return "-";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (Array.isArray(val)) return val.length === 0 ? "-" : val.join(", ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function formatFieldName(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ProfileEditHistory({ logs }: ProfileEditHistoryProps) {
  if (logs.length === 0) {
    return null;
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title gap-2">
          <History className="h-5 w-5" />
          Edit History
        </h2>
        <div className="space-y-4">
          {logs.map((log) => (
            <div key={log.id} className="border-base-300 border-l-2 pl-4">
              <div className="flex items-baseline justify-between">
                <span className="font-medium text-sm">{log.editorName}</span>
                <span className="text-base-content/50 text-xs">
                  {log.createdAt
                    ? new Date(log.createdAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : "Date unavailable"}
                </span>
              </div>
              <ul className="mt-1 space-y-0.5">
                {Object.entries(log.changes).map(([field, { from, to }]) => (
                  <li key={field} className="text-base-content/70 text-xs">
                    <span className="font-medium">{formatFieldName(field)}</span>:{" "}
                    <span className="line-through">{formatValue(from)}</span> <span>&rarr;</span>{" "}
                    <span>{formatValue(to)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
