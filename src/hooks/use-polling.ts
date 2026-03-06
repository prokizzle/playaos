"use client";

import { useQuery } from "@tanstack/react-query";

interface UsePollingOptions<T> {
  queryKey: string[];
  fetcher: () => Promise<T>;
  intervalMs?: number;
  enabled?: boolean;
}

/**
 * Hook that polls a server endpoint at a regular interval.
 * Built on React Query's refetchInterval.
 */
export function usePolling<T>({ queryKey, fetcher, intervalMs = 5000, enabled = true }: UsePollingOptions<T>) {
  return useQuery({
    queryKey,
    queryFn: fetcher,
    refetchInterval: intervalMs,
    refetchIntervalInBackground: false,
    enabled,
  });
}
