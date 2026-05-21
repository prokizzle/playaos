"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface ShiftSignup {
  id: string;
  shift_id: string;
  user_id: string;
  [key: string]: unknown;
}

interface UseRealtimeShiftsOptions {
  initialData: ShiftSignup[];
  shiftId?: string;
  enabled?: boolean;
}

/**
 * Live shift signup updates via Supabase Realtime.
 * Replaces usePollShifts (was 5s polling interval).
 */
export function useRealtimeShifts({ initialData, shiftId, enabled = true }: UseRealtimeShiftsOptions) {
  return useRealtimeTable<ShiftSignup>({
    table: "shift_signups",
    initialData,
    filter: shiftId ? { column: "shift_id", value: shiftId } : undefined,
    enabled,
  });
}
