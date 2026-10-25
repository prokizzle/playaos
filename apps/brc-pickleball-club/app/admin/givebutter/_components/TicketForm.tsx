"use client";

import { useActionState } from "react";
import { createTicket } from "../actions";
import type { Result as State } from "../form-state";

export function TicketForm({ campaignId }: { campaignId: number }) {
  const [state, action, pending] = useActionState(createTicket, { ok: false, reason: "" });

  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="campaignId" value={campaignId} />
      <input
        type="text"
        aria-label="Ticket name"
        disabled={pending}
        name="name"
        required
        placeholder="General admission"
        className="input input-bordered input-xs w-36"
      />
      <input
        type="number"
        aria-label="Ticket price"
        disabled={pending}
        name="price"
        required
        placeholder="600"
        min={0}
        step="0.01"
        className="input input-bordered input-xs w-20"
      />
      <input
        type="number"
        aria-label="Ticket quantity"
        disabled={pending}
        name="totalQuantity"
        placeholder="Qty"
        min={1}
        className="input input-bordered input-xs w-16"
      />
      <button type="submit" disabled={pending} className="btn btn-primary btn-xs">
        {pending ? "…" : "Create ticket"}
      </button>
      {state.ok && <span className="text-success text-xs">✓</span>}
      {state.reason && <span className="text-error text-xs">{state.reason}</span>}
    </form>
  );
}
