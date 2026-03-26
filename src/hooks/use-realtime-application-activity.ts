"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface ActivityEntry {
  id: string;
  [key: string]: unknown;
}

interface UseRealtimeApplicationActivityOptions {
  applicationId: string;
  initialData: ActivityEntry[];
  enabled?: boolean;
}

/**
 * Live application activity updates via Supabase Realtime.
 * Subscribes to application audit logs for the application.
 * Replaces usePollApplicationActivity (was 10s polling interval).
 */
export function useRealtimeApplicationActivity({
  applicationId,
  initialData,
  enabled = true,
}: UseRealtimeApplicationActivityOptions) {
  return useRealtimeTable<ActivityEntry>({
    table: "application_audit_logs",
    initialData,
    filter: { column: "application_id", value: applicationId },
    enabled,
  });
}
