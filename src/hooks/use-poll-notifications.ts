"use client";

import { useRef } from "react";

import { usePolling } from "./use-polling";

interface UsePollNotificationsOptions {
  enabled?: boolean;
}

export function usePollNotifications({ enabled = true }: UsePollNotificationsOptions = {}) {
  const lastTimestamp = useRef(new Date().toISOString());

  return usePolling({
    queryKey: ["poll-notifications"],
    fetcher: async () => {
      const res = await fetch(`/api/poll/notifications?since=${lastTimestamp.current}`);
      const data = await res.json();
      lastTimestamp.current = data.timestamp;
      return data.data;
    },
    intervalMs: 15000,
    enabled,
  });
}
