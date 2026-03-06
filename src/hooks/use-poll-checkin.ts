"use client";

import { useRef } from "react";

import { usePolling } from "./use-polling";

interface UsePollCheckinOptions {
  enabled?: boolean;
}

export function usePollCheckin({ enabled = true }: UsePollCheckinOptions = {}) {
  const lastTimestamp = useRef(new Date().toISOString());

  return usePolling({
    queryKey: ["poll-checkin"],
    fetcher: async () => {
      const res = await fetch(`/api/poll/checkin?since=${lastTimestamp.current}`);
      const data = await res.json();
      lastTimestamp.current = data.timestamp;
      return data.data;
    },
    intervalMs: 3000,
    enabled,
  });
}
