"use client";

import { useState, useTransition } from "react";

import { Badge, type BadgeTone, Button, type ButtonVariant, Card } from "@playaos/ui-kit";

type Decision = "confirmed" | "waitlisted" | "declined";

export interface RosterEntry {
  id: string;
  name: string | null;
  email: string | null;
  status: string;
  /** Decisions this row allows, computed on the server from its status. */
  decisions: Decision[];
}

export interface ParticipationRosterActions {
  decide: (
    eventId: string,
    participationId: string,
    decision: Decision,
  ) => Promise<{ success: true } | { success: false; error: string }>;
}

const STATUS_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Pending", tone: "warning" },
  legacy_unknown: { label: "Status unknown (imported)", tone: "warning" },
  waitlisted: { label: "Waitlisted", tone: "info" },
  confirmed: { label: "Confirmed", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const DECISION_BUTTONS: Record<Decision, { verb: string; variant: ButtonVariant }> = {
  confirmed: { verb: "Confirm", variant: "primary" },
  waitlisted: { verb: "Waitlist", variant: "outline" },
  declined: { verb: "Decline", variant: "ghost" },
};

/** One event's participants. Undecided rows get confirm / waitlist / decline actions. */
export function ParticipationRoster({
  eventId,
  rows,
  actions,
}: {
  eventId: string;
  rows: RosterEntry[];
  actions: ParticipationRosterActions;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [, startTransition] = useTransition();

  function decide(row: RosterEntry, decision: Decision) {
    setError(null);
    setPendingIds((ids) => new Set(ids).add(row.id));
    startTransition(async () => {
      const result = await actions.decide(eventId, row.id, decision);
      if (!result.success) setError(result.error);
      setPendingIds((ids) => {
        const next = new Set(ids);
        next.delete(row.id);
        return next;
      });
    });
  }

  return (
    <Card title="Participants">
      {error ? (
        <p className="alert alert-error mb-4" role="alert">
          {error}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-base-content/70">No one is participating in this event yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Participant</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Decision</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const name = row.name || row.email || "Unnamed member";
                const status = STATUS_LABELS[row.status] ?? { label: row.status, tone: "neutral" as const };
                return (
                  <tr key={row.id}>
                    <td>
                      <div className="font-medium">{name}</div>
                      {row.email && row.name ? <div className="text-base-content/60 text-sm">{row.email}</div> : null}
                    </td>
                    <td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-2">
                        {row.decisions.map((decision) => (
                          <Button
                            aria-label={`${DECISION_BUTTONS[decision].verb} ${name}`}
                            disabled={pendingIds.has(row.id)}
                            key={decision}
                            onClick={() => decide(row, decision)}
                            size="sm"
                            type="button"
                            variant={DECISION_BUTTONS[decision].variant}
                          >
                            {DECISION_BUTTONS[decision].verb}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
