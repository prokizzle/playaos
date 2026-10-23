"use client";

import { useActionState } from "react";
import { createDuesRecord } from "../actions";

type State = { ok: true; reason?: string } | { ok: false; reason: string };

export function CreateDuesForm({
  members,
}: {
  members: { id: string; name: string | null; firstName: string; lastName: string; email: string }[];
}) {
  const [state, action, pending] = useActionState(createDuesRecord, { ok: false, reason: "" });

  return (
    <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
      <select name="userId" required className="select select-bordered select-xs w-48">
        <option value="">Select member…</option>
        {members.map((m) => {
          const label = m.name ?? [m.firstName, m.lastName].filter(Boolean).join(" ").trim();
          return (
            <option key={m.id} value={m.id}>{label} ({m.email})</option>
          );
        })}
      </select>
      <input type="number" name="amount" required placeholder="Amount" min={1} step="0.01" className="input input-bordered input-xs w-24" />
      <select name="paymentMethod" className="select select-bordered select-xs w-28">
        <option value="">Manual</option>
        <option value="givebutter">Givebutter</option>
        <option value="cash">Cash</option>
        <option value="waived">Waived</option>
      </select>
      <button type="submit" disabled={pending} className="btn btn-primary btn-xs">
        {pending ? "…" : "Create"}
      </button>
      {state.ok && <span className="text-success text-xs">✓</span>}
      {state.reason && <span className="text-error text-xs">{state.reason}</span>}
    </form>
  );
}
