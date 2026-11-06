import type { EventRequirementReadiness } from "@playa-os/portal-data/org/event-requirement-writes";
import { Badge } from "@playaos/ui-kit";

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  waitlisted: "Waitlisted",
};

/**
 * Each active participant against each required item: done (when, by whom) or missing. An item
 * that does not apply to a participant (first-timer only, for a returning volunteer) reads "n/a".
 */
export function ReadinessTable({
  readiness,
  formatTime,
}: {
  readiness: EventRequirementReadiness;
  formatTime: (value: string) => string;
}) {
  if (readiness.participants.length === 0) {
    return <p className="text-base-content/70 text-sm">No one is registered yet.</p>;
  }
  if (readiness.requirements.length === 0) {
    return <p className="text-base-content/70 text-sm">This event has no required checklist items.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <caption className="sr-only">Volunteer readiness by required checklist item</caption>
        <thead>
          <tr>
            <th scope="col">Volunteer</th>
            <th scope="col">Status</th>
            {readiness.requirements.map((requirement) => (
              <th key={requirement.id} scope="col">
                {requirement.title}
              </th>
            ))}
            <th scope="col">Missing</th>
          </tr>
        </thead>
        <tbody>
          {readiness.participants.map((participant) => {
            const items = new Map(participant.items.map((item) => [item.requirementId, item]));
            return (
              <tr key={participant.participationId}>
                <th scope="row" className="font-normal">
                  <div className="font-medium">{participant.name ?? "Unnamed volunteer"}</div>
                  {participant.email && <div className="text-base-content/60 text-xs">{participant.email}</div>}
                </th>
                <td>{STATUS_LABELS[participant.status] ?? participant.status}</td>
                {readiness.requirements.map((requirement) => {
                  const item = items.get(requirement.id);
                  if (!item) return <td key={requirement.id}>n/a</td>;
                  if (!item.completed) {
                    return (
                      <td key={requirement.id}>
                        <Badge tone="warning" size="sm">
                          Missing
                        </Badge>
                      </td>
                    );
                  }
                  return (
                    <td key={requirement.id}>
                      <Badge tone="success" size="sm">
                        Done
                      </Badge>
                      <div className="text-base-content/60 text-xs">
                        {item.completedAt ? formatTime(item.completedAt) : "Time unknown"}
                        {item.completedByName ? ` · by ${item.completedByName}` : ""}
                      </div>
                    </td>
                  );
                })}
                <td>{participant.missingCount}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
