"use client";

import { useEffect, useState } from "react";

import { usePlayaOSContext } from "../context";

export type UseRealtimeStatus = "idle" | "connecting" | "open" | "closed" | "error";

export interface UseRealtimeResult<T = unknown> {
  /** The most recent event payload parsed from the server stream. Cleared
   *  when the channel changes or becomes empty so consumers never see a
   *  stale payload from a different subscription. */
  data: T | null;
  /** Connection state — `idle` before the effect runs (or when channel is
   *  empty), `connecting` while the fetch is in flight, `open` once the
   *  server returns an OK response (the headers are in; body is being
   *  streamed), `closed` after a clean shutdown / unmount, `error` on a
   *  failure that the auto-reconnect loop has surfaced. */
  status: UseRealtimeStatus;
  /** The most recent error, if `status === "error"`. Cleared the moment
   *  a subsequent connection succeeds. */
  error: Error | null;
}

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

/**
 * Subscribe to a server-sent realtime channel from the PlayaOS API.
 *
 * Uses `fetch` + `ReadableStream` (not the browser's native `EventSource`)
 * because EventSource can't send custom headers — and we need the
 * `Authorization: Bearer pk_live_*` header that auth on every other API
 * call rides on. See ADR-008.
 *
 * Behavior contract:
 * - On mount: connects to `GET /api/v1/realtime/{channel}` with the
 *   Provider's API key. Status transitions: `idle` → `connecting` → `open`
 *   (open is set once the response headers arrive — body streaming begins
 *   immediately after).
 * - Each SSE `data:` record is JSON-parsed and exposed as `data`. Records
 *   with empty `data:` payloads (used as keepalives by some channels) are
 *   filtered before reaching the consumer.
 * - On transient errors (network drop, 5xx): reconnect with exponential
 *   backoff (1s → 2s → 4s → 8s → 16s, capped at 30s). The first successful
 *   event after a reconnect resets the backoff. Surfacing `error` is
 *   transient — it clears as soon as the next connection succeeds.
 * - On 401/403: do NOT reconnect — the API key is invalid or lacks scope,
 *   reconnecting would just hammer auth. Surfaces as `status: "error"`.
 * - On unmount or channel change: aborts the fetch via AbortController,
 *   cancels any pending backoff timer, and clears `data` / `error` so a
 *   re-subscription starts from a clean slate.
 *
 * Throws if used outside `<PlayaOSProvider>`.
 */
export function useRealtime<T = unknown>(channel: string): UseRealtimeResult<T> {
  // Reach into the context for `client` (api key + base URL) without making
  // the public client surface grow a streaming method — SSE is a niche
  // transport that doesn't fit the rest of the api-client surface.
  const ctx = usePlayaOSContext();

  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<UseRealtimeStatus>("idle");
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    // Empty channel = "not subscribed". Reset to a clean idle state so a
    // previous subscription's payload can't leak through.
    if (!channel) {
      setData(null);
      setError(null);
      setStatus("idle");
      return;
    }

    // Channel just changed — clear the previous channel's data and any
    // stale error before starting the new connection.
    setData(null);
    setError(null);
    setStatus("connecting");

    let backoff = INITIAL_BACKOFF_MS;
    let cancelled = false;
    let backoffTimer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();

    // Read access to the underlying private members of PlayaOSClient.
    // The client doesn't expose its baseUrl/apiKey publicly; we read them
    // off the context's client via known properties. This is intentional —
    // useRealtime is the only consumer that needs raw streaming, and we
    // don't want to grow the public api-client surface for it.
    const client = ctx.client as unknown as { baseUrl?: string; apiKey?: string };
    const baseUrl = client.baseUrl ?? `https://${ctx.organization}.playaos.app`;
    const apiKey = client.apiKey ?? "";

    async function connect() {
      while (!cancelled) {
        try {
          const url = `${baseUrl.replace(/\/$/, "")}/api/v1/realtime/${encodeURIComponent(channel)}`;
          const res = await fetch(url, {
            headers: { Authorization: `Bearer ${apiKey}`, Accept: "text/event-stream" },
            signal: controller.signal,
          });

          if (res.status === 401 || res.status === 403) {
            // Auth failures are terminal — reconnecting would just hammer.
            if (!cancelled) {
              setStatus("error");
              setError(new Error(`Realtime subscription denied (HTTP ${res.status})`));
            }
            return;
          }

          if (!res.ok || !res.body) {
            throw new Error(`Realtime connection failed: HTTP ${res.status}`);
          }

          if (!cancelled) {
            setStatus("open");
            // Successful (re)connect — clear any stale error from a prior
            // failed attempt so consumers don't see `status: "open"` next
            // to a non-null `error`.
            setError(null);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          // SSE wire format: records are separated by blank lines (\n\n).
          // Within a record, lines starting with `data:` carry payload;
          // `event:`, `id:`, `:` (comment) lines are metadata we can ignore
          // for v1 (the data line is enough to identify the payload).
          // Empty `data:` records are filtered as keepalives.
          while (!cancelled) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let recordEnd = buffer.indexOf("\n\n");
            while (recordEnd !== -1) {
              const record = buffer.slice(0, recordEnd);
              buffer = buffer.slice(recordEnd + 2);
              const dataLines = record
                .split("\n")
                .filter((l) => l.startsWith("data:"))
                .map((l) => l.slice(5).replace(/^ /, ""));
              const joined = dataLines.join("\n");
              // Filter empty data: records (keepalives) so they don't
              // overwrite the consumer's last real payload.
              if (joined.length > 0) {
                try {
                  const payload = JSON.parse(joined) as T;
                  if (!cancelled) {
                    setData(payload);
                    // Successful event resets the backoff so the next
                    // disconnect starts the ladder over from 1s.
                    backoff = INITIAL_BACKOFF_MS;
                  }
                } catch {
                  // Ignore malformed payloads — the channel may emit
                  // server-control records we're not meant to surface.
                }
              }
              recordEnd = buffer.indexOf("\n\n");
            }
          }

          // Server closed the stream cleanly → fall through to reconnect
          // (unless we're cancelled, in which case the loop exits).
          if (cancelled) return;
        } catch (e) {
          if (cancelled || controller.signal.aborted) return;
          setStatus("error");
          setError(e instanceof Error ? e : new Error(String(e)));
        }

        if (cancelled) return;
        // Backoff before reconnect, then double (capped). Holding the
        // timer in a closure variable lets the effect cleanup cancel it
        // on unmount / channel change so it doesn't keep this loop alive.
        await new Promise<void>((resolve) => {
          backoffTimer = setTimeout(() => {
            backoffTimer = null;
            resolve();
          }, backoff);
        });
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
        if (!cancelled) setStatus("connecting");
      }
    }

    void connect();

    return () => {
      cancelled = true;
      controller.abort();
      if (backoffTimer) {
        clearTimeout(backoffTimer);
        backoffTimer = null;
      }
      setStatus("closed");
    };
  }, [channel, ctx.client, ctx.organization]);

  return { data, status, error };
}
