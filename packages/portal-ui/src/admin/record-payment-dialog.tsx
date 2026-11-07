"use client";

import { useRef, useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

export interface RecordPaymentDialogActions {
  record: (formData: FormData) => Promise<{ error?: string; success?: boolean }>;
}

interface Member {
  id: string;
  name: string;
  email: string | null;
  balance: number;
}

interface RecordPaymentDialogProps {
  /** Who can pay. */
  members: Member[];
  /**
   * Who a payment can cover, when that is narrower than `members`: an event payment covers only
   * the event's participants, while any camp member may pay on their behalf. Defaults to `members`.
   */
  recipients?: Member[];
  actions: RecordPaymentDialogActions;
}

export function RecordPaymentDialog({ members, recipients = members, actions }: RecordPaymentDialogProps) {
  const [loading, setLoading] = useState(false);
  const [selectedMember, setSelectedMember] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const member = members.find((m) => m.id === selectedMember);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setError(null);
    try {
      const result = await actions.record(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      dialogRef.current?.close();
      setSelectedMember("");
    } catch (err) {
      logError(err, { action: "recordPaymentDialog.record" });
      setError("Failed to record payment. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function openDialog() {
    setError(null);
    dialogRef.current?.showModal();
  }

  function handleClose() {
    // Restore focus to the trigger button when dialog closes (a11y).
    triggerRef.current?.focus();
  }

  return (
    <>
      <Button ref={triggerRef} variant="primary" onClick={openDialog}>
        Record Manual Payment
      </Button>

      <dialog ref={dialogRef} className="modal" onClose={handleClose}>
        <div className="modal-box">
          <h3 className="font-bold text-lg">Record Manual Payment</h3>

          {error && (
            <div role="alert" className="alert alert-error mt-3">
              <span>{error}</span>
            </div>
          )}

          <form action={handleSubmit} className="mt-4 space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="member_id" className="fieldset-legend">
                Member
              </label>
              <select
                id="member_id"
                name="user_id"
                className="select select-bordered w-full"
                value={selectedMember}
                onChange={(e) => setSelectedMember(e.target.value)}
                required
              >
                <option value="">Select member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.email ? ` (${m.email})` : ""}
                    {m.balance > 0
                      ? ` - $${m.balance.toFixed(2)} due`
                      : m.balance < 0
                        ? ` - $${Math.abs(m.balance).toFixed(2)} credit`
                        : " - Paid"}
                  </option>
                ))}
              </select>
            </fieldset>

            {member && (
              <p className="text-base-content/60 text-sm">
                {member.balance > 0
                  ? `Balance due: $${member.balance.toFixed(2)}`
                  : member.balance < 0
                    ? `Credit: $${Math.abs(member.balance).toFixed(2)}`
                    : "Paid in full"}
              </p>
            )}

            <fieldset className="fieldset">
              <label htmlFor="paid_for_user_id" className="fieldset-legend">
                Pay on behalf of (optional)
              </label>
              <select
                id="paid_for_user_id"
                name="paid_for_user_id"
                className="select select-bordered w-full"
                defaultValue=""
              >
                <option value="">Same as above (self-payment)</option>
                {recipients
                  .filter((m) => m.id !== selectedMember)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.email ? ` (${m.email})` : ""}
                    </option>
                  ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="amount" className="fieldset-legend">
                Amount
              </label>
              <input
                id="amount"
                name="amount"
                type="number"
                className="input input-bordered w-full"
                step="0.01"
                min="0.01"
                required
                defaultValue={member && member.balance > 0 ? member.balance : undefined}
              />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="method" className="fieldset-legend">
                Payment Method
              </label>
              <select id="method" name="method" className="select select-bordered w-full" defaultValue="cash">
                <option value="cash">Cash</option>
                <option value="check">Check</option>
                <option value="venmo">Venmo</option>
                <option value="other">Other</option>
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="notes" className="fieldset-legend">
                Notes (optional)
              </label>
              <input id="notes" name="notes" className="input input-bordered w-full" />
            </fieldset>

            <Button type="submit" variant="primary" className="w-full" disabled={loading}>
              {loading ? "Recording..." : "Record Payment"}
            </Button>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
