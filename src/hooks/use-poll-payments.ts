"use client";

import { useRef } from "react";

import { usePolling } from "./use-polling";

interface UsePollPaymentsOptions {
  enabled?: boolean;
}

export function usePollPayments({ enabled = true }: UsePollPaymentsOptions = {}) {
  const lastTimestamp = useRef(new Date().toISOString());

  return usePolling({
    queryKey: ["poll-payments"],
    fetcher: async () => {
      const res = await fetch(`/api/poll/payments?since=${lastTimestamp.current}`);
      const data = await res.json();
      lastTimestamp.current = data.timestamp;
      return data.data;
    },
    intervalMs: 10000,
    enabled,
  });
}
