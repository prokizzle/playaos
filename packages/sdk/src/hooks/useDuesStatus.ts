"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { DuesStatus, PlayaOSClient } from "@playaos/api-client";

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

// Per-client in-flight dedup keyed on memberId so two components inside the
// same Provider asking for the same member share one network round-trip.
// WeakMap on the client object scopes dedup per Provider (different api keys
// produce different client identities) and auto-cleans when the Provider
// unmounts and the client is garbage-collected.
const inflightByClient = new WeakMap<PlayaOSClient, Map<string, Promise<DuesStatus[]>>>();

function getInflight(client: PlayaOSClient, key: string, fetcher: () => Promise<DuesStatus[]>): Promise<DuesStatus[]> {
  let perClient = inflightByClient.get(client);
  if (!perClient) {
    perClient = new Map();
    inflightByClient.set(client, perClient);
  }
  const existing = perClient.get(key);
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    perClient.delete(key);
  });
  perClient.set(key, promise);
  return promise;
}

function normalizeError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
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
 * the full list scoped to the calling api key.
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
 * Throws if used outside `<PlayaOSProvider>` so the missing-Provider
 * mistake surfaces at the call site.
 */
export function useDuesStatus(memberId?: string): UseDuesStatusResult {
  const { client } = usePlayaOSContext();

  const [state, setState] = useState<HookState>(INITIAL_STATE);

  // Sequence requests so a stale response can't overwrite a fresher one.
  // Every fetch (effect-triggered or refetch-triggered) increments the
  // counter; on resolution we commit state only if our id is still the
  // latest. Handles every interleaving: refetch-during-mount, rapid
  // refetch, prop-change-during-refetch.
  const latestRequestId = useRef(0);

  // `enabled` mirrors @tanstack/react-query's pattern (and `useMember`'s
  // `enabled: Boolean(id)`). undefined is whole-list mode (always fetch);
  // a real string is enabled only if non-empty so we don't fire 400s for
  // half-loaded ids.
  const enabled = memberId === undefined ? true : memberId.length > 0;

  // Namespaced so the whole-list sentinel can't collide with a real memberId.
  // A real `memberId === "__all__"` produces key `"m:__all__"`, distinct from
  // the whole-list key `"__all__"`.
  const dedupKey = memberId === undefined ? "__all__" : `m:${memberId}`;

  const fetchOnce = useCallback(
    () => client.dues.list(memberId === undefined ? undefined : { userId: memberId }),
    [client, memberId],
  );

  const runFetch = useCallback(
    async (bypassDedup: boolean, keepStaleDataDuringLoading: boolean) => {
      const requestId = ++latestRequestId.current;
      setState((prev) => ({
        status: "loading",
        data: keepStaleDataDuringLoading ? prev.data : undefined,
        error: undefined,
      }));
      try {
        const promise = bypassDedup ? fetchOnce() : getInflight(client, dedupKey, fetchOnce);
        const result = await promise;
        if (requestId !== latestRequestId.current) return;
        setState({ status: "success", data: result, error: undefined });
      } catch (e) {
        if (requestId !== latestRequestId.current) return;
        setState((prev) => ({
          status: "error",
          data: keepStaleDataDuringLoading ? prev.data : undefined,
          error: normalizeError(e),
        }));
      }
    },
    [client, dedupKey, fetchOnce],
  );

  useEffect(() => {
    if (!enabled) {
      // Identity changed to a disabled query (e.g. memberId went from a
      // real id back to ""). Clear so consumers don't keep rendering the
      // previous scope's data while waiting for a real id.
      latestRequestId.current++;
      setState(INITIAL_STATE);
      return;
    }
    // Effect-triggered fetch (mount or scope change) — drop any stale
    // data so a scope swap can't leak previous results into the new query.
    void runFetch(false, /* keepStaleDataDuringLoading */ false);
  }, [enabled, runFetch]);

  const refetch = useCallback(async () => {
    // refetch is a no-op when the query is disabled — there's nothing to
    // re-run. The component should pass a real id before calling refetch.
    if (!enabled) return;
    // User-triggered refetch — keep current data visible during reload so
    // the UI doesn't flash empty.
    await runFetch(true, /* keepStaleDataDuringLoading */ true);
  }, [enabled, runFetch]);

  return { ...state, refetch } as UseDuesStatusResult;
}
