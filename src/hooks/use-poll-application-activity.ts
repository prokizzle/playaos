"use client";

import { useRef } from "react";

import { usePolling } from "./use-polling";

interface UsePollApplicationActivityOptions {
  applicationId: string;
  enabled?: boolean;
}

export function usePollApplicationActivity({ applicationId, enabled = true }: UsePollApplicationActivityOptions) {
  const lastTimestamp = useRef(new Date().toISOString());

  return usePolling({
    queryKey: ["poll-application-activity", applicationId],
    fetcher: async () => {
      const res = await fetch(`/api/poll/application-activity?since=${lastTimestamp.current}`);
      const data = await res.json();
      lastTimestamp.current = data.timestamp;
      return data.data;
    },
    intervalMs: 10000,
    enabled,
  });
}
