"use client";

import { useId, useRef, useState, useTransition } from "react";

import { X } from "lucide-react";

import type { MemberPayment, UnmatchedRefund } from "@/app/(portal)/admin/payments/actions";
import { isErr } from "@/lib/errors/result";

interface Member {
  id: string;
  name: string;
  email: string;
}

interface LinkRefundDialogActions {
  getMemberPayments: typeof import("@/app/(portal)/admin/payments/actions").getMemberPayments;
  linkRefundToPayment: typeof import("@/app/(portal)/admin/payments/actions").linkRefundToPayment;
}

interface Props {
  refund: UnmatchedRefund;
  members: Member[];
  actions: LinkRefundDialogActions;
  onLinked: () => void;
}

export function LinkRefundDialog({ refund, members, actions, onLinked }: Props) {
  const inputId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const currentMemberIdRef = useRef<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [memberPayments, setMemberPayments] = useState<MemberPayment[]>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const filteredMembers =
    search.length > 1
      ? members.filter(
          (m) =>
            m.name.toLowerCase().includes(search.toLowerCase()) || m.email.toLowerCase().includes(search.toLowerCase()),
        )
      : [];

  function open() {
    currentMemberIdRef.current = null;
    setSearch("");
    setSelectedMember(null);
    setMemberPayments([]);
    setSelectedPaymentId(null);
    setError(null);
    dialogRef.current?.showModal();
  }

  function close() {
    dialogRef.current?.close();
  }

  async function handleSelectMember(member: Member) {
    currentMemberIdRef.current = member.id;
    setSelectedMember(member);
    setSearch(member.name || member.email);
    setSelectedPaymentId(null);
    setMemberPayments([]);
    setError(null);
    setLoadingPayments(true);
    try {
      const payments = await actions.getMemberPayments(member.id);
      if (currentMemberIdRef.current === member.id) {
        setMemberPayments(payments);
      }
    } catch (e) {
      if (currentMemberIdRef.current === member.id) {
        setError(e instanceof Error ? e.message : "Failed to load payments");
      }
    } finally {
      if (currentMemberIdRef.current === member.id) {
        setLoadingPayments(false);
      }
    }
  }

  function handleConfirm() {
    if (!selectedPaymentId) return;
    setError(null);
    startTransition(async () => {
      const result = await actions.linkRefundToPayment(refund.id, selectedPaymentId);
      if (isErr(result)) {
        setError(result.error);
      } else {
        close();
        onLinked();
      }
    });
  }

  const refundDate = new Date(refund.refunded_at).toLocaleDateString();
  const canConfirm = !!selectedPaymentId && !isPending;

  return (
    <>
      <button type="button" className="btn btn-sm btn-outline" onClick={open}>
        Link
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg">
          <button
            type="button"
            aria-label="Close"
            className="btn btn-ghost btn-sm btn-square absolute top-2 right-2"
            onClick={close}
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="mb-1 font-bold text-lg">Link Refund to Payment</h3>
          <p className="mb-4 text-base-content/60 text-sm">
            ${refund.amount.toFixed(2)} refund on {refundDate}
            {refund.reason ? ` · ${refund.reason.replace(/_/g, " ")}` : ""}
          </p>

          <div className="space-y-4">
            <div>
              <label htmlFor={inputId} className="fieldset-legend mb-1">
                Search member
              </label>
              <input
                id={inputId}
                type="text"
                className="input input-bordered w-full"
                placeholder="Name or email…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelectedMember(null);
                  setMemberPayments([]);
                  setSelectedPaymentId(null);
                }}
              />
              {filteredMembers.length > 0 && !selectedMember && (
                <ul className="menu mt-1 max-h-40 overflow-y-auto rounded-box border border-base-300 bg-base-100 shadow">
                  {filteredMembers.slice(0, 8).map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => handleSelectMember(m)}>
                        <span className="font-medium">{m.name || m.email}</span>
                        {m.name && <span className="text-base-content/50 text-xs">{m.email}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {selectedMember && (
              <div>
                <p className="fieldset-legend mb-1">Select payment to link</p>
                {loadingPayments && <span className="loading loading-spinner loading-sm" />}
                {!loadingPayments && memberPayments.length === 0 && (
                  <p className="text-base-content/50 text-sm">No succeeded payments found for this member.</p>
                )}
                {!loadingPayments && memberPayments.length > 0 && (
                  <ul className="space-y-1">
                    {memberPayments.map((p) => {
                      const date = p.payment_date ? new Date(p.payment_date).toLocaleDateString() : "—";
                      return (
                        <li key={p.id}>
                          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-base-300 p-2 hover:bg-base-200 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                            <input
                              type="radio"
                              name="payment"
                              className="radio radio-primary radio-sm"
                              value={p.id}
                              checked={selectedPaymentId === p.id}
                              onChange={() => setSelectedPaymentId(p.id)}
                            />
                            <span className="flex-1 text-sm">
                              <span className="font-medium">${p.amount.toFixed(2)}</span>
                              <span className="ml-2 text-base-content/50">{date}</span>
                              {p.payment_method && (
                                <span className="ml-2 text-base-content/40">· {p.payment_method}</span>
                              )}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {error && <p className="text-error text-sm">{error}</p>}
          </div>

          <div className="modal-action mt-6">
            <form method="dialog">
              <button type="submit" className="btn btn-ghost">
                Cancel
              </button>
            </form>
            <button type="button" className="btn btn-primary" disabled={!canConfirm} onClick={handleConfirm}>
              {isPending && <span className="loading loading-spinner loading-xs" />}
              Link & mark refunded
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
