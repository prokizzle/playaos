"use client";

import { useState } from "react";

interface PaymentFormProps {
  vendorId: string;
  createAction: (formData: FormData) => Promise<void>;
}

export function PaymentForm({ vendorId, createAction }: PaymentFormProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    try {
      await createAction(formData);
      setIsExpanded(false);
    } finally {
      setIsPending(false);
    }
  }

  if (!isExpanded) {
    return (
      <button type="button" className="btn btn-sm btn-outline" onClick={() => setIsExpanded(true)}>
        + Add Payment
      </button>
    );
  }

  return (
    <form action={handleSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="vendorId" value={vendorId} />

      <fieldset className="fieldset">
        <label className="fieldset-legend text-sm" htmlFor="payment-amount">
          Amount *
        </label>
        <input
          id="payment-amount"
          type="number"
          name="amount"
          required
          min="0"
          step="0.01"
          placeholder="0.00"
          className="input input-bordered input-sm w-28 bg-base-200"
        />
      </fieldset>

      <fieldset className="fieldset flex-1">
        <label className="fieldset-legend text-sm" htmlFor="payment-description">
          Description
        </label>
        <input
          id="payment-description"
          type="text"
          name="description"
          placeholder="e.g., Deposit, Final payment"
          className="input input-bordered input-sm w-full bg-base-200"
        />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend text-sm" htmlFor="payment-due-date">
          Due Date
        </label>
        <input id="payment-due-date" type="date" name="dueDate" className="input input-bordered input-sm bg-base-200" />
      </fieldset>

      <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
        {isPending ? "Adding..." : "Add"}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsExpanded(false)}>
        Cancel
      </button>
    </form>
  );
}
