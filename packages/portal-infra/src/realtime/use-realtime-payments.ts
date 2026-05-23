"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface DuesPayment {
  id: string;
  user_id: string;
  [key: string]: unknown;
}

interface UseRealtimePaymentsOptions {
  initialData: DuesPayment[];
  /** Scope subscription to a single user's payments (member view). */
  userId?: string;
  /** Scope subscription to an org (admin view). Required for multi-tenant safety in admin contexts. */
  orgId?: string;
  enabled?: boolean;
  /** Cap buffered rows — signal-only consumers (banner notifiers) should pass a small value. */
  maxBuffer?: number;
}

/**
 * Live payment updates via Supabase Realtime.
 * Replaces usePollPayments (was 10s polling interval).
 *
 * Pass `userId` to scope to one user's payments (member dashboard) or
 * `orgId` for the full org stream (admin dashboard). At least one is
 * required to avoid subscribing to the global `dues_payments` table.
 * `maxBuffer` caps the internal buffer so a long admin session doesn't
 * accumulate every INSERT.
 */
export function useRealtimePayments({
  initialData,
  userId,
  orgId,
  enabled = true,
  maxBuffer,
}: UseRealtimePaymentsOptions) {
  const filter = userId ? { column: "user_id", value: userId } : orgId ? { column: "org_id", value: orgId } : undefined;
  // Refuse to subscribe to the global stream when scope is missing — the
  // doc says scope is required but the original fallback still ran with
  // filter: undefined, which is a multi-tenant leak.
  const scoped = enabled && filter !== undefined;
  return useRealtimeTable<DuesPayment>({
    table: "dues_payments",
    initialData,
    enabled: scoped,
    filter,
    maxBuffer,
  });
}
