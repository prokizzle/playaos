"use client";

import { useState } from "react";
import { getDuesPaymentUrl } from "../actions";

export function PayDuesButton({ amount }: { amount: number }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onPay() {
    setPending(true);
    setError(null);
    const res = await getDuesPaymentUrl();
    if (!res.ok) {
      setError(res.reason);
      setPending(false);
      return;
    }

    // Givebutter supports an in-context popup; Crowded sets X-Frame-Options so
    // it can only open standalone (same constraint documented in BRC-17).
    if (res.modalSupported && res.provider === "givebutter") {
      const popup = window.open(
        res.url,
        "givebutter-dues",
        "popup,width=500,height=820",
      );
      // Popup blocked → fall back to a full-tab navigation so payment still works.
      if (!popup) window.location.assign(res.url);
    } else {
      window.open(res.url, "_blank", "noopener,noreferrer");
    }
    setPending(false);
  }

  return (
    <div>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={onPay}
        disabled={pending}
      >
        {pending ? "Opening…" : `Pay dues ($${amount})`}
      </button>
      {error && <p className="mt-2 text-error text-sm">{error}</p>}
    </div>
  );
}
