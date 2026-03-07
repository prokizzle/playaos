"use client";

import { useRef } from "react";

import { usePolling } from "./use-polling";

interface UsePollShiftsOptions {
  year: number;
  enabled?: boolean;
}

export function usePollShifts({ year, enabled = true }: UsePollShiftsOptions) {
  const lastTimestamp = useRef(new Date().toISOString());

  return usePolling({
    queryKey: ["poll-shifts", String(year)],
    fetcher: async () => {
      const res = await fetch(`/api/poll/shifts?since=${lastTimestamp.current}`);
      const data = await res.json();
      lastTimestamp.current = data.timestamp;
      return data.data;
    },
    intervalMs: 5000,
    enabled,
  });
}
