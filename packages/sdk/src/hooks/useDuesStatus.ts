"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { DuesStatus, EventScopeParams, PlayaOSClient } from "@playaos/api-client";

import { usePlayaOSContext } from "../context";

export type UseDuesStatusStatus = "idle" | "loading" | "success" | "error";

/**
 * Discriminated union — narrowing on `status` proves `data` is present in
 * "success" and `error` is present in "error". `data` may also be present
 * in "loading"/"error" *after a refetch* because user-triggered refetch
 * keeps the previous data visible during reload (no flash of empty UI).
 * On effect-triggered runs (mount / scope change) data is cleared so a
 * scope swap can't leak the previous query's results into the new one.
 */
export type UseDuesStatusResult =
  | { status: "idle"; data: undefined; error: undefined; refetch: () => Promise<void> }
  | { status: "loading"; data: DuesStatus[] | undefined; error: undefined; refetch: () => Promise<void> }
  | { status: "success"; data: DuesStatus[]; error: undefined; refetch: () => Promise<void> }
  | { status: "error"; data: DuesStatus[] | undefined; error: Error; refetch: () => Promise<void> };

type HookState = Omit<UseDuesStatusResult, "refetch">;

const INITIAL_STATE: HookState = { status: "idle", data: undefined, error: undefined };

interface Inflight {
  promise: Promise<DuesStatus[]>;
  controller: AbortController;
  consumers: number;
}

// Per-client in-flight dedup keyed on memberId so two components inside the
// same Provider asking for the same member share one network round-trip.
// WeakMap on the client object scopes dedup per Provider (different api keys
// produce different client identities) and auto-cleans when the Provider
// unmounts and the client is garbage-collected.
const inflightByClient = new WeakMap<PlayaOSClient, Map<string, Inflight>>();

/**
 * Subscribe to a deduplicated in-flight request. Returns the shared promise
 * and an `unsubscribe` function. Each call increments the consumer count.
 * `unsubscribe` decrements it — only the last unsubscribe aborts the fetch
 * so a single consumer unmounting does not cancel a request another consumer
 * is still waiting for.
 */
function getInflight(
  client: PlayaOSClient,
  key: string,
  fetcher: (signal: AbortSignal) => Promise<DuesStatus[]>,
): { promise: Promise<DuesStatus[]>; unsubscribe: () => void } {
  let perClient = inflightByClient.get(client);
  if (!perClient) {
    perClient = new Map();
    inflightByClient.set(client, perClient);
  }
  const map = perClient;

  const existing = map.get(key);
  if (existing) {
    existing.consumers++;
    const entry = existing;
    return {
      promise: entry.promise,
      unsubscribe: () => {
        entry.consumers--;
        if (entry.consumers <= 0) {
          entry.controller.abort();
          if (map.get(key) === entry) map.delete(key);
        }
      },
    };
  }

  const controller = new AbortController();
  // Use `let` + definite-assignment so the .finally() closure can reference
  // `entry` before the variable initializer runs — .finally() fires
  // asynchronously, so `entry` is always assigned by then.
  let entry!: Inflight;
  const promise = fetcher(controller.signal).finally(() => {
    if (map.get(key) === entry) map.delete(key);
  });
  entry = { promise, controller, consumers: 1 };
  map.set(key, entry);

  return {
    promise,
    unsubscribe: () => {
      entry.consumers--;
      if (entry.consumers <= 0) {
        entry.controller.abort();
        if (map.get(key) === entry) map.delete(key);
      }
    },
  };
}

function normalizeError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

function isAbortError(e: unknown): boolean {
  // fetch() rejects with DOMException (not Error) in some runtimes on abort.
  // Check both shapes to be safe.
  return (e instanceof Error && e.name === "AbortError") || (e instanceof DOMException && e.name === "AbortError");
}

/**
 * Fetch dues status for a member.
 *
 * Returns a discriminated state object — narrow on `status` to safely
 * read `data` / `error`:
 *
 * ```tsx
 * function DuesPanel() {
 *   const { data, status, error, refetch } = useDuesStatus();
 *   if (status === "idle" || status === "loading") return <Spinner />;
 *   if (status === "error") return <ErrorBanner error={error} onRetry={refetch} />;
 *   return <DuesList items={data} />;
 * }
 * ```
 *
 * Pass `memberId` to look up dues for a specific member, or omit to fetch
 * the full list scoped to the calling api key. Pass `scope` (`{ eventId }` or
 * `{ year }`) to read one event or one annual year; without it the server
 * reads the org's configured active camp year (ADR-132).
 *
 * Falsy `memberId` (empty string) is treated as "not loaded yet" — the
 * hook stays in `"idle"` and does NOT fire a request. This matches the
 * `useMember(id)` pattern in `@playaos/react`. The dues endpoint
 * validates `userId` as a UUID, so dispatching `{ userId: "" }` would
 * generate a guaranteed 400 on every mount; skipping is the correct UX.
 *
 * In-flight requests are deduplicated per-Provider, so multiple components
 * asking for the same `memberId` share one network round-trip. `refetch()`
 * bypasses dedup (user-triggered intent should always be fresh) and keeps
 * the previous data visible during reload so the UI doesn't flash empty.
 *
 * Unmounting a component cancels its in-flight request via AbortSignal —
 * but only if it is the last consumer for that request. Two components
 * sharing a deduplicated fetch will not cancel until both unmount.
 *
 * Throws if used outside `<PlayaOSProvider>` so the missing-Provider
 * mistake surfaces at the call site.
 */
export function useDuesStatus(memberId?: string, scope?: EventScopeParams): UseDuesStatusResult {
  const { client } = usePlayaOSContext();

  const [state, setState] = useState<HookState>(INITIAL_STATE);

  // Sequence requests so a stale response can't overwrite a fresher one.
  const latestRequestId = useRef(0);

  // Cleanup handle for the current dedup subscription (effect-triggered fetch).
  const unsubscribeRef = useRef<(() => void) | null>(null);

  // Controller for user-triggered refetch — separate from the dedup path so
  // a refetch can be cancelled independently.
  const refetchControllerRef = useRef<AbortController | null>(null);

  // `enabled` mirrors @tanstack/react-query's pattern (and `useMember`'s
  // `enabled: Boolean(id)`). undefined is whole-list mode (always fetch);
  // a real string is enabled only if non-empty so we don't fire 400s for
  // half-loaded ids.
  const enabled = memberId === undefined ? true : memberId.length > 0;

  const eventId = scope?.eventId;
  const year = scope?.year;

  // Namespaced so the whole-list sentinel can't collide with a real memberId, and keyed on the
  // scope so two widgets for different events never share one response.
  const dedupKey = `${memberId === undefined ? "__all__" : `m:${memberId}`}|e:${eventId ?? ""}|y:${year ?? ""}`;

  const fetchOnce = useCallback(
    (signal: AbortSignal) => {
      const params = {
        ...(memberId === undefined ? {} : { userId: memberId }),
        ...(eventId === undefined ? {} : { eventId }),
        ...(year === undefined ? {} : { year }),
      };
      return client.dues.list(Object.keys(params).length > 0 ? params : undefined, { signal }).then((r) => r.data);
    },
    [client, memberId, eventId, year],
  );

  useEffect(() => {
    if (!enabled) {
      latestRequestId.current++;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      setState(INITIAL_STATE);
      return;
    }

    // Scope change — cancel any in-progress refetch for the previous scope.
    refetchControllerRef.current?.abort();
    refetchControllerRef.current = null;

    const requestId = ++latestRequestId.current;
    setState({ status: "loading", data: undefined, error: undefined });

    const { promise, unsubscribe } = getInflight(client, dedupKey, fetchOnce);
    unsubscribeRef.current = unsubscribe;

    promise
      .then((result) => {
        if (requestId !== latestRequestId.current) return;
        setState({ status: "success", data: result, error: undefined });
      })
      .catch((e) => {
        if (requestId !== latestRequestId.current) return;
        if (isAbortError(e)) return;
        setState({ status: "error", data: undefined, error: normalizeError(e) });
      });

    return () => {
      // Invalidate this hook instance's requestId so any still-pending .then/.catch
      // handlers (from a shared dedup promise another consumer kept alive) cannot
      // commit state to this now-unmounted component.
      latestRequestId.current++;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      refetchControllerRef.current?.abort();
      refetchControllerRef.current = null;
    };
  }, [enabled, client, dedupKey, fetchOnce]);

  const refetch = useCallback(async () => {
    if (!enabled) return;

    // Cancel any previous refetch before issuing a new one.
    refetchControllerRef.current?.abort();
    const controller = new AbortController();
    refetchControllerRef.current = controller;

    const requestId = ++latestRequestId.current;
    setState((prev) => ({ status: "loading", data: prev.data, error: undefined }));

    try {
      const result = await fetchOnce(controller.signal);
      if (requestId !== latestRequestId.current) return;
      if (controller.signal.aborted) return;
      setState({ status: "success", data: result, error: undefined });
    } catch (e) {
      if (requestId !== latestRequestId.current) return;
      if (isAbortError(e)) return;
      setState((prev) => ({ status: "error", data: prev.data, error: normalizeError(e) }));
    }
  }, [enabled, fetchOnce]);

  return { ...state, refetch } as UseDuesStatusResult;
}
