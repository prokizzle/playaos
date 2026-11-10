"use client";

import { useRef, useState } from "react";

import type { RefundablePaymentOption } from "@playa-os/portal-data/billing/refund-ledger";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

export interface VoidPaymentDialogActions {
  void: (formData: FormData) => Promise<Result<void>>;
}

interface Member {
  id: string;
  name: string;
  email: string | null;
  status: string;
}

interface VoidPaymentDialogProps {
  members: Member[];
  /** Manual payments with a balance left (`buildVoidablePaymentOptions`). */
  voidablePayments: RefundablePaymentOption[];
  actions: VoidPaymentDialogActions;
}

/** Two payments of one amount, method and day must still read apart: add the description and an id suffix. */
function paymentLabel(payment: RefundablePaymentOption) {
  const date = payment.paymentDate ? new Date(payment.paymentDate).toLocaleDateString() : "Undated";
  const parts = [date, `$${payment.remainingRefundable.toFixed(2)}`, payment.paymentMethod ?? "Unknown method"];
  if (payment.description) parts.push(payment.description);
  parts.push(`#${payment.paymentId.slice(-6)}`);
  return parts.join(" · ");
}

/**
 * Void a manual payment recorded by mistake (playa-0i3qp.11.78). Unlike a refund, no money moves:
 * the whole remaining balance is reversed with a negative ledger entry, and the original stays on
 * record.
 */
export function VoidPaymentDialog({ members, voidablePayments, actions }: VoidPaymentDialogProps) {
  const [loading, setLoading] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [isConfirming, setIsConfirming] = useState(false);
  const [revertStatus, setRevertStatus] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const member = members.find((m) => m.id === memberId) ?? null;
  const memberPayments = voidablePayments.filter((payment) => payment.memberId === memberId);
  const payment = memberPayments.find((p) => p.paymentId === paymentId) ?? null;

  function resetForm() {
    setMemberId("");
    setPaymentId("");
    setReason("");
    setNotes("");
    setIsConfirming(false);
    setRevertStatus(true);
    setErrorMessage(null);
  }

  function edit<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setIsConfirming(false);
      setErrorMessage(null);
    };
  }

  async function handleSubmit() {
    setLoading(true);
    setErrorMessage(null);
    try {
      const formData = new FormData();
      formData.set("member_id", memberId);
      formData.set("payment_id", paymentId);
      formData.set("reason", reason);
      formData.set("notes", notes);
      // As in the refund dialog: only an active member's demotion is the admin's call.
      if (member?.status === "active") formData.set("revert_status", revertStatus.toString());
      const result = await actions.void(formData);
      if (result.success) {
        dialogRef.current?.close();
        resetForm();
      } else {
        setErrorMessage(result.error ?? "Failed to void payment");
      }
    } catch (error) {
      logError(error, { action: "voidPaymentDialog.void" });
      setErrorMessage("Failed to void payment. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleContinue() {
    if (!member || !payment || !reason.trim()) {
      setErrorMessage("Select a member, choose a payment, and provide a reason.");
      return;
    }
    setErrorMessage(null);
    setIsConfirming(true);
  }

  return (
    <>
      <Button
        ref={triggerRef}
        variant="outline"
        onClick={() => {
          resetForm();
          dialogRef.current?.showModal();
        }}
      >
        Void Payment
      </Button>

      <dialog
        ref={dialogRef}
        className="modal"
        aria-modal="true"
        aria-labelledby="void-payment-title"
        onClose={() => {
          resetForm();
          triggerRef.current?.focus();
        }}
      >
        <div className="modal-box">
          <h3 id="void-payment-title" className="font-bold text-lg">
            Void Manual Payment
          </h3>
          <p className="text-base-content/60 text-sm">
            For a payment recorded by mistake, such as a bounced check. No money is returned: the payment is reversed in
            the ledger and kept on record. To return money, record a refund instead.
          </p>

          <div className="mt-4 space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="void_member_id" className="fieldset-legend">
                Member
              </label>
              <select
                id="void_member_id"
                className="select select-bordered w-full"
                value={memberId}
                onChange={(e) => {
                  edit(setMemberId)(e.target.value);
                  setPaymentId("");
                  setRevertStatus(true);
                }}
                required
              >
                <option value="">Select member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.email ? ` (${m.email})` : ""}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="void_payment_id" className="fieldset-legend">
                Manual Payment
              </label>
              <select
                id="void_payment_id"
                className="select select-bordered w-full"
                value={paymentId}
                onChange={(e) => edit(setPaymentId)(e.target.value)}
                disabled={!memberId}
                required
              >
                <option value="">{memberId ? "Select payment" : "Choose a member first"}</option>
                {memberPayments.map((p) => (
                  <option key={p.paymentId} value={p.paymentId}>
                    {paymentLabel(p)}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="void_reason" className="fieldset-legend">
                Reason
              </label>
              <input
                id="void_reason"
                className="input input-bordered w-full"
                placeholder="e.g. Check bounced, marked paid by mistake"
                value={reason}
                onChange={(e) => edit(setReason)(e.target.value)}
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="void_notes" className="fieldset-legend">
                Notes
              </label>
              <textarea
                id="void_notes"
                className="textarea textarea-bordered w-full"
                placeholder="Optional internal context"
                value={notes}
                onChange={(e) => edit(setNotes)(e.target.value)}
              />
            </fieldset>

            {isConfirming && member && payment && (
              <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
                <p className="font-semibold">Confirm void</p>
                <p>
                  Reverse ${payment.remainingRefundable.toFixed(2)} of {member.name}&apos;s payment from{" "}
                  {payment.paymentDate ? new Date(payment.paymentDate).toLocaleDateString() : "an unknown date"}.
                </p>
                {member.status === "active" && (
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-warning checkbox-sm mt-0.5"
                      checked={revertStatus}
                      onChange={(e) => setRevertStatus(e.target.checked)}
                    />
                    <span className="text-base-content/80 text-sm">
                      Revert member status to <strong>Approved</strong> if this void drops them below paid
                    </span>
                  </label>
                )}
              </div>
            )}

            {errorMessage && (
              <div className="alert alert-error text-sm">
                <span>{errorMessage}</span>
              </div>
            )}

            {isConfirming ? (
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => setIsConfirming(false)}
                  disabled={loading}
                >
                  Back
                </Button>
                <Button type="button" variant="error" className="flex-1" onClick={handleSubmit} disabled={loading}>
                  {loading ? "Voiding..." : "Confirm Void"}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="error"
                className="w-full"
                onClick={handleContinue}
                disabled={loading || !memberId || !paymentId || !reason.trim()}
              >
                Continue
              </Button>
            )}
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
