"use client";

import { useRef, useState } from "react";

import type { Result } from "@/lib/errors/result";

export interface RecordRefundDialogActions {
  record: (formData: FormData) => Promise<Result<void>>;
}

interface Member {
  id: string;
  name: string;
  email: string;
}

interface RecordRefundDialogProps {
  members: Member[];
  actions: RecordRefundDialogActions;
}

export function RecordRefundDialog({ members, actions }: RecordRefundDialogProps) {
  const [loading, setLoading] = useState(false);
  const [selectedMember, setSelectedMember] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setErrorMessage(null);
    try {
      const result = await actions.record(formData);
      if (result.success) {
        dialogRef.current?.close();
        setSelectedMember("");
      } else {
        setErrorMessage(result.error ?? "Failed to record refund");
      }
    } finally {
      setLoading(false);
    }
  }

  function openDialog() {
    dialogRef.current?.showModal();
  }

  function handleClose() {
    setErrorMessage(null);
    triggerRef.current?.focus();
  }

  return (
    <>
      <button ref={triggerRef} type="button" className="btn btn-outline btn-error" onClick={openDialog}>
        Record Refund
      </button>

      <dialog ref={dialogRef} className="modal" aria-modal="true" onClose={handleClose}>
        <div className="modal-box">
          <h3 className="font-bold text-lg">Record Refund</h3>
          <p className="text-base-content/60 text-sm">
            Record a refund for a member. The amount will be subtracted from their payment total.
          </p>

          <form action={handleSubmit} className="mt-4 space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="refund_member_id" className="fieldset-legend">
                Member
              </label>
              <select
                id="refund_member_id"
                name="member_id"
                className="select select-bordered w-full"
                value={selectedMember}
                onChange={(e) => setSelectedMember(e.target.value)}
                required
              >
                <option value="">Select member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.email})
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="refund_amount" className="fieldset-legend">
                Refund Amount
              </label>
              <input
                id="refund_amount"
                name="amount"
                type="number"
                className="input input-bordered w-full"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                required
              />
              <span className="fieldset-label">
                Enter a positive amount. It will be recorded as a negative payment.
              </span>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="refund_reason" className="fieldset-legend">
                Reason
              </label>
              <input
                id="refund_reason"
                name="reason"
                className="input input-bordered w-full"
                placeholder="e.g. Duplicate payment, early departure"
                required
              />
            </fieldset>

            {errorMessage && (
              <div className="alert alert-error text-sm">
                <span>{errorMessage}</span>
              </div>
            )}

            <button type="submit" className="btn btn-error w-full" disabled={loading}>
              {loading ? "Recording..." : "Record Refund"}
            </button>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
