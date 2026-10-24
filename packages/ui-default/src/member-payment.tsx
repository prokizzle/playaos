"use client";

import { type MemberPaymentOptions, useMemberPayment } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export interface MemberPaymentProps extends MemberPaymentOptions {
  label?: string;
  className?: string;
}
export function MemberPayment({
  label = "Continue to payment",
  unavailableReason,
  className,
  ...options
}: MemberPaymentProps) {
  const disabled = options.disabled || !!unavailableReason;
  const payment = useMemberPayment({ ...options, disabled, unavailableReason });
  return (
    <div className={cn("space-y-2", className)} aria-busy={payment.busy}>
      {unavailableReason && <p className="text-base-content/60 text-sm">{unavailableReason}</p>}
      <button
        type="button"
        className="btn btn-primary"
        disabled={disabled || payment.busy || payment.status === "confirmed"}
        onClick={() => void payment.launch()}
      >
        {payment.phase === "launching" ? "Opening checkout…" : payment.status === "pending" ? "Reopen checkout" : label}
      </button>
      {payment.error != null && (
        <p role="alert" className="text-error text-sm">
          {payment.error instanceof Error
            ? payment.error.message
            : "Payment checkout is unavailable. Please try again."}
        </p>
      )}
      {payment.status !== "idle" && (
        <p role="status" className="text-sm">
          {payment.status === "confirmed" ? "Payment confirmed." : "Checkout opened. Payment confirmation is pending."}
        </p>
      )}
      {options.actions.confirmPayment && payment.status === "pending" && (
        <button
          type="button"
          className="btn btn-outline"
          disabled={disabled || payment.busy}
          onClick={() => void payment.checkStatus()}
        >
          {payment.phase === "checking" ? "Checking payment…" : "Check payment status"}
        </button>
      )}
    </div>
  );
}
