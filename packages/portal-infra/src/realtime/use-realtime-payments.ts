"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface DuesPayment {
  id: string;
  user_id: string;
  [key: string]: unknown;
}

interface UseRealtimePaymentsOptions {
  initialData: DuesPayment[];
  userId?: string;
  enabled?: boolean;
}

/**
 * Live payment updates via Supabase Realtime.
 * Replaces usePollPayments (was 10s polling interval).
 *
 * Pass `userId` to scope the subscription to a single user's payments.
 */
export function useRealtimePayments({ initialData, userId, enabled = true }: UseRealtimePaymentsOptions) {
  return useRealtimeTable<DuesPayment>({
    table: "dues_payments",
    initialData,
    enabled,
    filter: userId ? { column: "user_id", value: userId } : undefined,
  });
}
