"use client";

import { useEffect, useRef, useState } from "react";

import { useRealtimePayments } from "@/hooks/use-realtime-payments";

/**
 * Subscribe to dues_payments via Realtime and detect an INSERT matching the current user and year.
 * Returns `true` once a payment row appears — used to swap the wizard for a success screen.
 */
export function usePaymentSuccess(userId: string, year: number) {
  const [paid, setPaid] = useState(false);
  // Track whether we've already detected payment to avoid re-triggering
  const detectedRef = useRef(false);

  const payments = useRealtimePayments({ initialData: [], userId, enabled: !paid });

  useEffect(() => {
    if (detectedRef.current) return;

    const hasPayment = payments.some(
      (p: { user_id?: string; userId?: string; year?: number }) =>
        (p.user_id ?? p.userId) === userId && p.year === year,
    );

    if (hasPayment) {
      detectedRef.current = true;
      setPaid(true);
    }
  }, [payments, userId, year]);

  return paid;
}
