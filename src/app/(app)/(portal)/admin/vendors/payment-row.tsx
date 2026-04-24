"use client";

import { useState } from "react";

import { Pencil } from "lucide-react";

interface Payment {
  id: string;
  amount: number;
  description: string | null;
  due_date: string | null;
  paid_date: string | null;
  status: string;
}

interface PaymentRowProps {
  payment: Payment;
  statusColors: Record<string, string>;
  updateAction: (formData: FormData) => Promise<void>;
  markPaidAction: (formData: FormData) => Promise<void>;
}

export function PaymentRow({ payment, statusColors, updateAction, markPaidAction }: PaymentRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function handleUpdate(formData: FormData) {
    setIsPending(true);
    try {
      await updateAction(formData);
      setIsEditing(false);
    } finally {
      setIsPending(false);
    }
  }

  if (isEditing) {
    return (
      <tr>
        <td colSpan={5} className="p-4">
          <form action={handleUpdate} className="space-y-3">
            <input type="hidden" name="paymentId" value={payment.id} />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <fieldset className="fieldset">
                <label className="fieldset-legend text-xs" htmlFor={`edit-desc-${payment.id}`}>
                  Description
                </label>
                <input
                  id={`edit-desc-${payment.id}`}
                  type="text"
                  name="description"
                  defaultValue={payment.description ?? ""}
                  placeholder="e.g., Initial deposit"
                  className="input input-bordered input-sm w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend text-xs" htmlFor={`edit-amount-${payment.id}`}>
                  Amount *
                </label>
                <input
                  id={`edit-amount-${payment.id}`}
                  type="number"
                  name="amount"
                  required
                  step="0.01"
                  min="0"
                  defaultValue={payment.amount}
                  className="input input-bordered input-sm w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend text-xs" htmlFor={`edit-due-${payment.id}`}>
                  Due Date
                </label>
                <input
                  id={`edit-due-${payment.id}`}
                  type="date"
                  name="dueDate"
                  defaultValue={payment.due_date ?? ""}
                  className="input input-bordered input-sm w-full bg-base-200"
                />
              </fieldset>
            </div>

            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary btn-xs" disabled={isPending}>
                {isPending ? "Saving..." : "Save"}
              </button>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setIsEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>{payment.description || "-"}</td>
      <td className="font-mono">${payment.amount.toLocaleString()}</td>
      <td>{payment.due_date || "-"}</td>
      <td>
        <span className={`badge ${statusColors[payment.status]}`}>{payment.status}</span>
      </td>
      <td>
        <div className="flex gap-1">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setIsEditing(true)}
            aria-label="Edit payment"
          >
            <Pencil className="h-3 w-3" />
          </button>
          {payment.status !== "paid" && (
            <form action={markPaidAction} className="inline">
              <input type="hidden" name="paymentId" value={payment.id} />
              <input type="hidden" name="status" value="paid" />
              <button type="submit" className="btn btn-xs btn-success">
                Mark Paid
              </button>
            </form>
          )}
        </div>
      </td>
    </tr>
  );
}
