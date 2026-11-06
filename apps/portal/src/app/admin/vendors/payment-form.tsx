"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

interface PaymentFormProps {
  vendorId: string;
  /** The rendered event scope token (ADR-132); the action re-authorizes it. */
  scope: string;
  createAction: (formData: FormData) => Promise<void>;
}

export function PaymentForm({ vendorId, scope, createAction }: PaymentFormProps) {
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
      <Button variant="outline" size="sm" onClick={() => setIsExpanded(true)}>
        + Add Payment
      </Button>
    );
  }

  return (
    <form action={handleSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="vendorId" value={vendorId} />
      <input type="hidden" name="scope" value={scope} />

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

      <Button variant="primary" size="sm" type="submit" loading={isPending}>
        {isPending ? "Adding..." : "Add"}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setIsExpanded(false)}>
        Cancel
      </Button>
    </form>
  );
}
