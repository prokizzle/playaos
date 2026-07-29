"use client";

import { useRef, useState } from "react";

import type { RefundablePaymentOption } from "@playa-os/portal-data/billing/refund-ledger";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

export interface RecordRefundDialogActions {
  record: (formData: FormData) => Promise<Result<void>>;
}

interface Member {
  id: string;
  name: string;
  email: string | null;
  status: string;
}

interface RecordRefundDialogProps {
  members: Member[];
  refundablePayments: RefundablePaymentOption[];
  actions: RecordRefundDialogActions;
}

export function RecordRefundDialog({ members, refundablePayments, actions }: RecordRefundDialogProps) {
  const [loading, setLoading] = useState(false);
  const [selectedMember, setSelectedMember] = useState<string>("");
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [isConfirming, setIsConfirming] = useState(false);
  const [revertStatus, setRevertStatus] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedMemberRecord = members.find((member) => member.id === selectedMember) ?? null;
  const memberPayments = refundablePayments.filter((payment) => payment.memberId === selectedMember);
  const selectedPayment = memberPayments.find((payment) => payment.paymentId === selectedPaymentId) ?? null;
  const numericAmount = Number.parseFloat(amount);

  function resetForm() {
    setSelectedMember("");
    setSelectedPaymentId("");
    setAmount("");
    setReason("");
    setNotes("");
    setIsConfirming(false);
    setRevertStatus(true);
    setErrorMessage(null);
  }

  async function handleSubmit() {
    setLoading(true);
    setErrorMessage(null);
    try {
      const formData = new FormData();
      formData.set("member_id", selectedMember);
      formData.set("original_payment_id", selectedPaymentId);
      formData.set("amount", amount);
      formData.set("reason", reason);
      formData.set("notes", notes);
      // Only post revert_status when the checkbox is actually rendered
      // (member is active). Posting it for non-active members would let
      // the server flip an inactive member back to "approved" silently.
      if (selectedMemberRecord?.status === "active") {
        formData.set("revert_status", revertStatus.toString());
      }

      const result = await actions.record(formData);
      if (result.success) {
        dialogRef.current?.close();
        resetForm();
      } else {
        setErrorMessage(result.error ?? "Failed to record refund");
      }
    } catch (error) {
      logError(error, { action: "recordRefundDialog.record" });
      setErrorMessage("Failed to record refund. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function openDialog() {
    resetForm();
    dialogRef.current?.showModal();
  }

  function handleClose() {
    resetForm();
    triggerRef.current?.focus();
  }

  function handleContinue() {
    if (!selectedMember || !selectedPaymentId || !reason.trim() || !amount.trim() || !selectedPayment) {
      setErrorMessage("Select a member, choose a payment, enter an amount, and provide a reason.");
      return;
    }

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setErrorMessage("Enter a valid positive refund amount.");
      return;
    }

    if (numericAmount > selectedPayment.remainingRefundable) {
      setErrorMessage(
        `Refund amount exceeds the remaining refundable balance of $${selectedPayment.remainingRefundable.toFixed(2)}.`,
      );
      return;
    }

    setErrorMessage(null);
    setIsConfirming(true);
  }

  return (
    <>
      <Button ref={triggerRef} variant="outline" className="btn-error" onClick={openDialog}>
        Record Refund
      </Button>

      <dialog ref={dialogRef} className="modal" aria-modal="true" onClose={handleClose}>
        <div className="modal-box">
          <h3 className="font-bold text-lg">Record Refund</h3>
          <p className="text-base-content/60 text-sm">
            Record a refund as a negative ledger entry tied to the original payment for this member.
          </p>

          <div className="mt-4 space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="refund_member_id" className="fieldset-legend">
                Member
              </label>
              <select
                id="refund_member_id"
                name="member_id"
                className="select select-bordered w-full"
                value={selectedMember}
                onChange={(e) => {
                  setSelectedMember(e.target.value);
                  setSelectedPaymentId("");
                  setAmount("");
                  setIsConfirming(false);
                  setRevertStatus(true);
                  setErrorMessage(null);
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
              <label htmlFor="refund_original_payment_id" className="fieldset-legend">
                Original Payment
              </label>
              <select
                id="refund_original_payment_id"
                name="original_payment_id"
                className="select select-bordered w-full"
                value={selectedPaymentId}
                onChange={(e) => {
                  setSelectedPaymentId(e.target.value);
                  setAmount("");
                  setIsConfirming(false);
                  setRevertStatus(true);
                  setErrorMessage(null);
                }}
                disabled={!selectedMember}
                required
              >
                <option value="">{selectedMember ? "Select original payment" : "Choose a member first"}</option>
                {memberPayments.map((payment) => (
                  <option key={payment.paymentId} value={payment.paymentId}>
                    {payment.paymentDate ? new Date(payment.paymentDate).toLocaleDateString() : "Undated"} · $
                    {payment.remainingRefundable.toFixed(2)} refundable · {payment.paymentMethod ?? "Unknown method"}
                  </option>
                ))}
              </select>
              {selectedMember && memberPayments.length === 0 && (
                <span className="fieldset-label text-error">
                  This member has no refundable payments for the active year.
                </span>
              )}
            </fieldset>

            {selectedPayment && (
              <div className="rounded-lg border border-base-300 bg-base-200/50 p-3 text-sm">
                <p className="font-medium">{selectedPayment.description}</p>
                <p className="text-base-content/70">
                  Original: ${selectedPayment.originalAmount.toFixed(2)} · Already refunded: $
                  {selectedPayment.refundedAmount.toFixed(2)} · Remaining: $
                  {selectedPayment.remainingRefundable.toFixed(2)}
                </p>
                {selectedPayment.payerName && (
                  <p className="text-base-content/70">Paid by: {selectedPayment.payerName}</p>
                )}
              </div>
            )}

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
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setIsConfirming(false);
                }}
                required
              />
              <span className="fieldset-label">
                Enter a positive amount up to the remaining refundable balance. It will be recorded as a negative
                payment.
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
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setIsConfirming(false);
                }}
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="refund_notes" className="fieldset-legend">
                Notes
              </label>
              <textarea
                id="refund_notes"
                name="notes"
                className="textarea textarea-bordered w-full"
                placeholder="Optional internal context for the refund ledger"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setIsConfirming(false);
                }}
              />
            </fieldset>

            {isConfirming && selectedMemberRecord && selectedPayment && (
              <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
                <div>
                  <p className="font-semibold">Confirm refund</p>
                  <p className="text-base-content/70">
                    {selectedMemberRecord.name}
                    {selectedMemberRecord.email ? ` (${selectedMemberRecord.email})` : ""}
                  </p>
                </div>
                <p>
                  Refund ${numericAmount.toFixed(2)} against the payment from{" "}
                  {selectedPayment.paymentDate
                    ? new Date(selectedPayment.paymentDate).toLocaleDateString()
                    : "Unknown date"}
                  .
                </p>
                <p>
                  Remaining refundable balance after confirmation: $
                  {Math.max(0, selectedPayment.remainingRefundable - numericAmount).toFixed(2)}
                </p>
                {selectedMemberRecord.status === "active" && (
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-warning checkbox-sm mt-0.5"
                      checked={revertStatus}
                      onChange={(e) => setRevertStatus(e.target.checked)}
                    />
                    <span className="text-base-content/80 text-sm">
                      Revert member status to <strong>Approved</strong> if this refund drops them below paid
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
                  {loading ? "Recording..." : "Confirm Refund"}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="error"
                className="w-full"
                onClick={handleContinue}
                disabled={loading || !selectedMember || !selectedPaymentId || !reason.trim() || !amount.trim()}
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
