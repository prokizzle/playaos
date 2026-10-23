import type { ApplicationEvent } from "@/lib/playaos/application";

const EVENT_LABEL: Record<string, string> = {
  status_change: "Status",
  note_added: "Note",
  tags_updated: "Tags",
  score_set: "Score",
};

function statusLabel(s: string): string {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AuditTimeline({ events }: { events: ApplicationEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-court/40">No activity yet.</p>;
  }

  return (
    <div className="space-y-2">
      {events.map((e) => (
        <div key={e.id} className="flex items-baseline gap-2 text-xs">
          <span className="shrink-0 font-medium text-court/50 w-14">
            {EVENT_LABEL[e.type] ?? e.type}
          </span>
          <span className="text-court/40 w-16 shrink-0">
            {new Date(e.timestamp).toLocaleDateString()}
          </span>
          <span className="text-court/80">
            {e.type === "status_change" && (
              <>
                {e.fromStatus ? statusLabel(e.fromStatus) : "—"} →{" "}
                {e.toStatus ? statusLabel(e.toStatus) : "—"}
              </>
            )}
            {e.type === "note_added" && "Added a note"}
            {e.type === "tags_updated" && "Updated tags"}
            {e.type === "score_set" && (
              <>
                Scored {e.metadata?.value ?? "—"}
              </>
            )}
            {!["status_change", "note_added", "tags_updated", "score_set"].includes(e.type) && (
              <span className="text-court/40">{e.type.replace(/_/g, " ")}</span>
            )}
          </span>
          {e.actorName && (
            <span className="text-court/40 ml-auto">{e.actorName}</span>
          )}
        </div>
      ))}
    </div>
  );
}
