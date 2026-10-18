"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { MemberGatePlan } from "@playaos/api-client";

export type OnboardingActionResult<T = void> = { success: true; data: T } | { success: false; error: string };
export interface MemberOnboardingSnapshot {
  gates: MemberGatePlan;
}

/** Follows the API's decision; a successful write alone never completes a gate. */
export function useMemberOnboarding<Snapshot extends MemberOnboardingSnapshot>(
  initialSnapshot: Snapshot,
  loadSnapshot: () => Promise<Snapshot>,
  onReady?: () => void,
) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [pendingWrites, setPendingWrites] = useState(0);
  const [reading, setReading] = useState(false);
  const latestRead = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latestRead.current++;
    };
  }, []);

  // False means the current read failed. Superseded/unmounted reads are handled without a failure signal.
  const refresh = useCallback(async (): Promise<boolean> => {
    const read = ++latestRead.current;
    setReading(true);
    setError(null);
    try {
      const next = await loadSnapshot();
      if (!mounted.current || read !== latestRead.current) return true;
      setSnapshot(next);
      if (next.gates.nextGate === null) onReady?.();
      return true;
    } catch (cause) {
      if (!mounted.current || read !== latestRead.current) return true;
      setError(`Progress could not be refreshed. ${cause instanceof Error ? cause.message : "Please try again."}`);
      return false;
    } finally {
      if (mounted.current && read === latestRead.current) setReading(false);
    }
  }, [loadSnapshot, onReady]);

  const commit = useCallback(
    async <T,>(
      operation: () => Promise<OnboardingActionResult<T>>,
      options?: { refresh?: boolean },
    ): Promise<OnboardingActionResult<T>> => {
      setPendingWrites((count) => count + 1);
      setError(null);
      let result: OnboardingActionResult<T>;
      try {
        result = await operation();
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Your changes could not be saved.";
        if (mounted.current) setError(message);
        return { success: false, error: message };
      } finally {
        if (mounted.current) setPendingWrites((count) => count - 1);
      }
      if (result.success) {
        if (options?.refresh !== false) await refresh();
      } else if (mounted.current) setError(result.error);
      return result;
    },
    [refresh],
  );

  return { snapshot, error, isPending: reading || pendingWrites > 0, refresh, commit };
}
