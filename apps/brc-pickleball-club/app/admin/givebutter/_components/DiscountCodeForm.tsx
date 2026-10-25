"use client";

import { useActionState } from "react";
import { createDiscountCode } from "../actions";
import type { Result as State } from "../form-state";

export function DiscountCodeForm({ campaignId }: { campaignId: number }) {
  const [state, action, pending] = useActionState(createDiscountCode, { ok: false, reason: "" });

  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="campaignId" value={campaignId} />
      <input
        type="text"
        aria-label="Discount code"
        disabled={pending}
        name="code"
        required
        placeholder="CODE20"
        className="input input-bordered input-xs w-24"
      />
      <select
        aria-label="Discount type"
        disabled={pending}
        name="type"
        defaultValue="percentage"
        className="select select-bordered select-xs w-24"
      >
        <option value="percentage">%</option>
        <option value="fixed">$</option>
      </select>
      <input
        type="number"
        aria-label="Discount amount"
        disabled={pending}
        name="amount"
        required
        placeholder="20"
        min={1}
        className="input input-bordered input-xs w-20"
      />
      <button type="submit" disabled={pending} className="btn btn-primary btn-xs">
        {pending ? "…" : "Add code"}
      </button>
      {state.ok && <span className="text-success text-xs">✓</span>}
      {state.reason && <span className="text-error text-xs">{state.reason}</span>}
    </form>
  );
}
