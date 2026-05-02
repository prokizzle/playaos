"use client";

import { useMemo } from "react";

import { Button, EditableRow, type EditableRowActions, Field, Input } from "@playaos/ui-kit";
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
  // Stays `Promise<void>` — the server action swallows errors via logError
  // and the page-level wrapper discards withErrorHandling's `{ success, error }`
  // shape. Surfacing inline errors requires both the page wrapper and this
  // prop to change shape, which is out of scope for the kit migration.
  // KNOWN GAP: a failed save currently collapses the row anyway because
  // the adapter below returns `{}` after every resolved call. File a
  // follow-up to plumb errors through if/when needed.
  updateAction: (formData: FormData) => Promise<void>;
  markPaidAction: (formData: FormData) => Promise<void>;
}

export function PaymentRow({ payment, statusColors, updateAction, markPaidAction }: PaymentRowProps) {
  // Memoize so the action object reference is stable across renders — the
  // payment id and updateAction prop are the only inputs that could
  // legitimately change the bound update function. No `delete` — payment
  // rows don't support deletion; the molecule's `deleteState.run` becomes
  // a no-op and the display render-prop doesn't wire a Delete button.
  const actions = useMemo<EditableRowActions>(
    () => ({
      update: async (formData) => {
        // The hidden `paymentId` field is appended client-side rather
        // than via JSX so the edit render-prop doesn't need an extra
        // hidden-input row.
        formData.set("paymentId", payment.id);
        await updateAction(formData);
        // EditableRow treats `undefined` as a no-op (preserves prior
        // error context, leaves form expanded) and `{}` as success
        // (closes edit mode). Since `updateAction` is `Promise<void>`
        // and we have no error signal, return `{}` so the molecule
        // exits edit mode after every resolved call. KNOWN GAP: this
        // means a failed save also collapses; see prop doc above.
        return {};
      },
    }),
    [payment.id, updateAction],
  );

  return (
    <EditableRow
      actions={actions}
      display={({ startEdit }) => (
        <>
          <td>{payment.description || "-"}</td>
          <td className="font-mono">${payment.amount.toLocaleString()}</td>
          <td>{payment.due_date || "-"}</td>
          <td>
            <span className={`badge ${statusColors[payment.status]}`}>{payment.status}</span>
          </td>
          <td>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="xs" onClick={startEdit} aria-label="Edit payment">
                <Pencil className="h-3 w-3" />
              </Button>
              {payment.status !== "paid" && (
                // Mark Paid is a separate inline form, not part of the edit
                // state machine — keep it adjacent to the Edit button so
                // the display cluster stays compact.
                <form action={markPaidAction} className="inline">
                  <input type="hidden" name="paymentId" value={payment.id} />
                  <input type="hidden" name="status" value="paid" />
                  <Button type="submit" variant="success" size="xs">
                    Mark Paid
                  </Button>
                </form>
              )}
            </div>
          </td>
        </>
      )}
      edit={({ saveState, cancel }) => (
        <td colSpan={5} className="p-4">
          <form onSubmit={saveState.onSubmit} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Field htmlFor={`edit-desc-${payment.id}`} label="Description">
                <Input
                  id={`edit-desc-${payment.id}`}
                  type="text"
                  name="description"
                  inputSize="sm"
                  defaultValue={payment.description ?? ""}
                  placeholder="e.g., Initial deposit"
                />
              </Field>

              <Field htmlFor={`edit-amount-${payment.id}`} label="Amount *">
                <Input
                  id={`edit-amount-${payment.id}`}
                  type="number"
                  name="amount"
                  inputSize="sm"
                  required
                  step="0.01"
                  min="0"
                  defaultValue={payment.amount}
                />
              </Field>

              <Field htmlFor={`edit-due-${payment.id}`} label="Due Date">
                <Input
                  id={`edit-due-${payment.id}`}
                  type="date"
                  name="dueDate"
                  inputSize="sm"
                  defaultValue={payment.due_date ?? ""}
                />
              </Field>
            </div>

            <div className="flex gap-2">
              <Button type="submit" size="xs" loading={saveState.isPending} loadingLabel="Saving...">
                Save
              </Button>
              <Button type="button" variant="ghost" size="xs" onClick={cancel}>
                Cancel
              </Button>
            </div>
            {saveState.error && (
              <p role="alert" className="w-full text-error text-sm">
                {saveState.error}
              </p>
            )}
          </form>
        </td>
      )}
    />
  );
}
