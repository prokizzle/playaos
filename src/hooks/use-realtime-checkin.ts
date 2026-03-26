"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface CheckinEntry {
  id: string;
  [key: string]: unknown;
}

interface UseRealtimeCheckinOptions {
  initialData: CheckinEntry[];
  enabled?: boolean;
}

/**
 * Live check-in updates via Supabase Realtime.
 * Replaces usePollCheckin (was 3s polling interval).
 */
export function useRealtimeCheckin({ initialData, enabled = true }: UseRealtimeCheckinOptions) {
  return useRealtimeTable<CheckinEntry>({
    table: "checkin_log",
    initialData,
    enabled,
  });
}
