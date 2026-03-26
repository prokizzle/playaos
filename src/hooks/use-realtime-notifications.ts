"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface Notification {
  id: string;
  [key: string]: unknown;
}

interface UseRealtimeNotificationsOptions {
  initialData: Notification[];
  enabled?: boolean;
}

/**
 * Live notification updates via Supabase Realtime.
 * Replaces usePollNotifications (was 15s polling interval).
 */
export function useRealtimeNotifications({ initialData, enabled = true }: UseRealtimeNotificationsOptions) {
  return useRealtimeTable<Notification>({
    table: "notification_log",
    initialData,
    enabled,
  });
}
