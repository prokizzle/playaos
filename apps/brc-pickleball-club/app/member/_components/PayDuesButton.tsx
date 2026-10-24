"use client";

import { MemberPayment } from "@playaos/ui-kit/payments";

import { getDuesPaymentUrl } from "../actions";

export function PayDuesButton({ amount, ownerKey }: { amount: number; ownerKey?: string }) {
  const unavailable = !Number.isFinite(amount) || amount <= 0;
  return (
    <MemberPayment
      ownerKey={ownerKey}
      label={unavailable ? "Pay dues" : `Pay dues ($${amount})`}
      disabled={unavailable}
      unavailableReason={unavailable ? "A payable dues balance is unavailable." : undefined}
      actions={{
        getCheckout: async () => {
          const result = await getDuesPaymentUrl();
          if (!result.ok) throw new Error(result.reason);
          return { provider: result.provider, url: result.url, modalSupported: result.modalSupported };
        },
      }}
    />
  );
}
