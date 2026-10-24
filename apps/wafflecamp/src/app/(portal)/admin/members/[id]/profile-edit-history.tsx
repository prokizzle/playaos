import { AdminActivityFeed } from "@playaos/ui-kit";

interface EditLogEntry {
  id: string;
  editorName: string;
  changes: Record<string, { from: unknown; to: unknown }>;
  createdAt: string | null;
}

interface ProfileEditHistoryProps {
  logs: EditLogEntry[] | null;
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
  if (logs?.length === 0) return null;
  return (
    <AdminActivityFeed
      title="Edit History"
      error={logs === null ? "Edit history is unavailable. Please reload this page." : undefined}
      entries={(logs ?? []).map((log) => ({
        id: log.id,
        label: log.editorName,
        timestamp: log.createdAt,
        details: (
          <ul className="mt-1 space-y-0.5">
            {Object.entries(log.changes).map(([field, { from, to }]) => (
              <li key={field} className="text-base-content/70 text-xs">
                <span className="font-medium">{formatFieldName(field)}</span>:{" "}
                <span className="line-through">{formatValue(from)}</span> <span>&rarr;</span>{" "}
                <span>{formatValue(to)}</span>
              </li>
            ))}
          </ul>
        ),
      }))}
      formatDate={(timestamp) =>
        new Date(timestamp).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      }
    />
  );
}
