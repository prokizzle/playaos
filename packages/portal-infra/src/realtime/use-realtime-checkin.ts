"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface CheckinEntry {
  id: string;
  [key: string]: unknown;
}

interface UseRealtimeCheckinOptions {
  initialData: CheckinEntry[];
  enabled?: boolean;
  /** Restrict realtime subscription to a single org. Required for multi-tenant safety. */
  orgId: string;
  /** Cap buffered rows — useful for signal-only consumers (default: unbounded). */
  maxBuffer?: number;
}

/**
 * Live check-in updates via Supabase Realtime.
 * Replaces usePollCheckin (was 3s polling interval).
 *
 * `orgId` scopes the subscription to a single org — without it the client
 * would subscribe to the entire `checkin_log` table and (depending on
 * Supabase RLS) may receive cross-tenant change events. Required, not optional.
 */
export function useRealtimeCheckin({ initialData, enabled = true, orgId, maxBuffer }: UseRealtimeCheckinOptions) {
  return useRealtimeTable<CheckinEntry>({
    table: "checkin_log",
    initialData,
    enabled,
    filter: { column: "org_id", value: orgId },
    maxBuffer,
  });
}
