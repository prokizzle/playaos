import type { JSX } from "react";

import { AlertTriangle } from "lucide-react";

interface PaymentEmailNoticeProps {
  /** The address incoming payments are matched on. Null/blank renders nothing. */
  email: string | null;
}

/**
 * Tells the member which address to enter in Givebutter.
 *
 * Payments are matched back to an account by email. When the address entered at
 * checkout doesn't match, the webhook creates a separate profile and the payment
 * lands there — the member keeps showing as unpaid while the money is in
 * Givebutter. Gmail dot variants are the common way this happens, because Gmail
 * delivers them to the same inbox but they are a different string to us.
 */
export function PaymentEmailNotice({ email }: PaymentEmailNoticeProps): JSX.Element | null {
  const trimmed = email?.trim();

  if (!trimmed) {
    return null;
  }

  return (
    <div role="note" className="mb-4 rounded-lg border border-warning/30 bg-warning/10 p-4">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
        <div className="space-y-1">
          <h3 className="font-semibold text-base-content">Use this email at checkout</h3>
          <p className="text-base-content/80 text-sm">
            Enter <code className="rounded bg-base-300/60 px-1.5 py-0.5 font-mono text-sm">{trimmed}</code> in
            Givebutter's contact fields.
          </p>
          <p className="text-base-content/60 text-sm">
            We match payments to your account by email. A different address — even the same inbox written differently,
            like an extra dot — won't be matched, and your dues will still show as unpaid.
          </p>
        </div>
      </div>
    </div>
  );
}
