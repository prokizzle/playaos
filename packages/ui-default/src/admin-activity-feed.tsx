import type { ReactNode } from "react";

export interface AdminActivityEntry {
  id: string;
  label: string;
  timestamp: string | null;
  actor?: string | null;
  subject?: string | null;
  body?: string | null;
  icon?: ReactNode;
  details?: ReactNode;
}
export interface AdminActivityFeedProps {
  entries: readonly AdminActivityEntry[];
  title?: string;
  loading?: boolean;
  error?: string | null;
  emptyMessage?: string;
  formatDate?: (timestamp: string) => ReactNode;
  renderDetails?: (entry: AdminActivityEntry) => ReactNode;
}
/** Host projection owns domain labels, permissions and ordering; unknown evidence stays visible. */
export function AdminActivityFeed({
  entries,
  title = "Activity",
  loading = false,
  error,
  emptyMessage = "No activity yet.",
  formatDate = (timestamp) => new Date(timestamp).toLocaleString(),
  renderDetails,
}: AdminActivityFeedProps) {
  return (
    <section className="card bg-base-100 shadow" aria-label={title} aria-busy={loading}>
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">{title}</h2>
      </div>
      <div className="p-6">
        {loading && <p role="status">Loading activity…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && !entries.length && <p className="text-center text-base-content/60">{emptyMessage}</p>}
        {entries.length > 0 && (
          <ol className="space-y-4">
            {entries.map((entry) => {
              const validDate = entry.timestamp !== null && !Number.isNaN(new Date(entry.timestamp).getTime());
              return (
                <li key={entry.id} className="flex gap-3">
                  {entry.icon && (
                    <div aria-hidden="true" className="mt-1 shrink-0 rounded-full bg-base-200 p-2">
                      {entry.icon}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-base-content">{entry.label || "Unknown activity"}</span>
                      <span className="text-base-content/60 text-sm">
                        {validDate && entry.timestamp ? (
                          <time dateTime={entry.timestamp}>{formatDate(entry.timestamp)}</time>
                        ) : (
                          entry.timestamp || "Unknown date"
                        )}
                      </span>
                    </div>
                    {entry.actor && <p className="text-base-content/60 text-sm">{entry.actor}</p>}
                    {(entry.subject || entry.body) && (
                      <div className="mt-2 rounded-md bg-base-200 p-3">
                        {entry.subject && <p className="font-medium text-base-content text-sm">{entry.subject}</p>}
                        {entry.body && (
                          <p className="mt-1 whitespace-pre-wrap break-words text-base-content/60 text-sm">
                            {entry.body}
                          </p>
                        )}
                      </div>
                    )}
                    {renderDetails ? renderDetails(entry) : entry.details}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
