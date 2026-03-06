"use client";

import { useEffect, useRef, useState } from "react";

import { usePollPayments } from "@/hooks/use-poll-payments";

/**
 * Poll for a dues_payments INSERT matching the current user and year.
 * Returns `true` once a payment row appears — used to swap the wizard for a success screen.
 *
 * Replaces the former Supabase Realtime subscription; polling is handled by usePollPayments.
 */
export function usePaymentSuccess(userId: string, year: number) {
  const [paid, setPaid] = useState(false);
  // Track whether we've already detected payment to avoid re-triggering
  const detectedRef = useRef(false);

  const { data: payments } = usePollPayments({ enabled: !paid });

  useEffect(() => {
    if (detectedRef.current || !payments) return;

    const hasPayment = Array.isArray(payments) && payments.some(
      (p: { userId?: string; year?: number }) => p.userId === userId && p.year === year,
    );

    if (hasPayment) {
      detectedRef.current = true;
      setPaid(true);
    }
  }, [payments, userId, year]);

  return paid;
}
