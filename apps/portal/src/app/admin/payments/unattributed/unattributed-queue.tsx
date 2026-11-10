"use client";

import { useState, useTransition } from "react";

import type { RerunOutcome, UnattributedPayment } from "@playa-os/portal-data/payments/unattributed-queue";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Badge, Button, Textarea } from "@playaos/ui-kit";

export interface UnattributedQueueActions {
  dismiss: (input: { markerKey: string; note?: string | null }) => Promise<Result<{ dismissed: boolean }>>;
  rerun: (input: { markerKey: string }) => Promise<Result<RerunOutcome>>;
}

const SOURCE_LABELS: Record<UnattributedPayment["prefix"], string> = {
  "event-attribution": "Givebutter campaign",
  "ticket-activation": "Givebutter ticket",
  "crowded-attribution": "Crowded collection",
};

const REFUSAL_MESSAGES: Record<Extract<RerunOutcome, { kind: "refused" }>["reason"], string> = {
  not_found: "This payment is no longer in the queue.",
  closed: "This payment was already resolved.",
  refunded: "This payment was refunded, so it cannot be re-run.",
  reversed: "This payment was voided or refunded by hand, so it cannot be re-run.",
  missing_webhook_data: "No stored webhook data for this payment, so it cannot be re-run. Dismiss it with a note.",
  invalid_webhook_data: "The stored webhook data is incomplete, so it cannot be re-run.",
};

function outcomeMessage(outcome: RerunOutcome): string {
  switch (outcome.kind) {
    case "attributed":
      return "Attributed. The payment left the queue.";
    case "dismissed":
      return "Another admin dismissed this payment while it was re-running.";
    case "still_unattributed":
      return `Still unattributed (${outcome.reason}). Check the mapping and try again.`;
    case "refused":
      return REFUSAL_MESSAGES[outcome.reason];
    case "failed":
      return "The re-run failed. Try again later.";
  }
}

function formatAmount(amount: string): string {
  const value = Number(amount);
  return Number.isFinite(value) ? value.toLocaleString("en-US", { style: "currency", currency: "USD" }) : amount;
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString("en-US", { dateStyle: "medium" }) : "—";
}

export function UnattributedQueue({
  rows,
  actions,
}: {
  rows: UnattributedPayment[];
  actions: UnattributedQueueActions;
}) {
  if (rows.length === 0) {
    return <p className="text-base-content/70">No unattributed payments are waiting.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Payment</th>
            <th scope="col">Payer</th>
            <th scope="col">Source</th>
            <th scope="col">Reason</th>
            <th scope="col">Last seen</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <QueueRow key={row.markerKey} row={row} actions={actions} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QueueRow({ row, actions }: { row: UnattributedPayment; actions: UnattributedQueueActions }) {
  const [pending, startTransition] = useTransition();
  const [dismissing, setDismissing] = useState(false);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  // Per marker, not per payment: one payment can carry an event-attribution and a ticket-activation
  // marker at once, and two rows must not share a textarea id.
  const noteId = `dismiss-note-${row.markerKey.replace(":", "-")}`;

  const rerun = () =>
    startTransition(async () => {
      const result = await actions.rerun({ markerKey: row.markerKey });
      setMessage(result.success ? outcomeMessage(result.data) : result.error);
    });

  const dismiss = () =>
    startTransition(async () => {
      const result = await actions.dismiss({ markerKey: row.markerKey, note: note.trim() || null });
      setMessage(result.success ? "Dismissed." : result.error);
      if (result.success) setDismissing(false);
    });

  return (
    <tr>
      <td>
        <div className="font-medium tabular-nums">{formatAmount(row.amount)}</div>
        <div className="text-base-content/60 text-xs">{formatDate(row.paymentDate)}</div>
      </td>
      <td>
        <div>{row.payerName ?? row.payerEmail ?? "Unknown payer"}</div>
        {row.payerName && row.payerEmail ? <div className="text-base-content/60 text-xs">{row.payerEmail}</div> : null}
        {row.memberName || row.memberEmail ? (
          <div className="text-base-content/60 text-xs">Recorded for {row.memberName ?? row.memberEmail}</div>
        ) : null}
      </td>
      <td>
        <Badge tone="neutral" size="sm">
          {SOURCE_LABELS[row.prefix]}
        </Badge>
      </td>
      <td className="font-mono text-xs">{row.reason}</td>
      <td className="text-sm">{formatDate(row.lastSeenAt)}</td>
      <td className="space-y-2">
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="primary" onClick={rerun} disabled={pending}>
            Re-run
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDismissing((open) => !open)} disabled={pending}>
            Dismiss
          </Button>
        </div>
        {dismissing ? (
          <div className="space-y-2">
            <label htmlFor={noteId} className="text-xs">
              Note (optional)
            </label>
            <Textarea id={noteId} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
            <Button size="sm" variant="warning" onClick={dismiss} disabled={pending}>
              Confirm dismiss
            </Button>
          </div>
        ) : null}
        {message ? (
          <p role="status" className="text-right text-xs">
            {message}
          </p>
        ) : null}
      </td>
    </tr>
  );
}
