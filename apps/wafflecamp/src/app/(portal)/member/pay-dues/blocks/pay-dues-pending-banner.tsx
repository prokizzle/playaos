"use client";

import { Clock } from "lucide-react";

import { formatCurrency } from "@/lib/content";

interface PayDuesPendingBannerProps {
  /** Total of the member's in-flight payment(s). */
  amount: number;
  /** Payment method of the pending payment (e.g. "ach"), or null. */
  paymentMethod: string | null;
}

/**
 * Shown when the member has a payment that Givebutter reports as pending — most
 * often an ACH bank transfer that takes days to clear. It tells them the payment
 * is processing so they don't pay again, and replaces the checkout for this state.
 */
export function PayDuesPendingBanner({ amount, paymentMethod }: PayDuesPendingBannerProps) {
  const isAch = paymentMethod === "ach";
  const methodLabel = isAch ? "bank transfer (ACH)" : "payment";
  const clearingWindow = isAch ? "3–5 business days" : "a few days";

  return (
    <div className="alert alert-warning items-start" role="status">
      <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
      <div>
        <h3 className="font-bold">Payment processing</h3>
        <p className="text-sm">
          We received your {methodLabel} of <span className="font-semibold">{formatCurrency(amount)}</span>. It can take{" "}
          {clearingWindow} to clear. <span className="font-semibold">No need to pay again</span> — your spot updates
          automatically once it settles.
        </p>
      </div>
    </div>
  );
}
