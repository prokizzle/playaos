"use client";

import { useCallback, useEffect, useRef } from "react";

import { useRouter } from "next/navigation";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

import { logWarning } from "@/lib/errors/logger";
import { usePlayaosBackend } from "@/lib/playaos/backend-context";
import { createClient } from "@/lib/supabase/client";

import { useVisiblePolling } from "./use-visible-polling";

const MAX_RETRIES = 5;
const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 30_000;

interface UseRealtimeChannelOptions {
  /** Human-readable name for logging (e.g., "shifts-realtime") */
  name: string;
  /** Factory that configures `.on()` listeners and returns the channel (do NOT call `.subscribe()`) */
  createChannel: (supabase: SupabaseClient) => RealtimeChannel;
  /** Re-create the channel when these deps change */
  deps?: unknown[];
  refresh?: () => unknown;
}

/**
 * Shared hook that subscribes to a Supabase Realtime channel with automatic
 * recovery on connection errors and expired JWTs.
 *
 * Callers configure their `.on()` listeners inside `createChannel` but should
 * NOT call `.subscribe()` — this hook manages the subscription lifecycle.
 */
export function useRealtimeChannel({ name, createChannel, deps = [], refresh }: UseRealtimeChannelOptions) {
  const backend = usePlayaosBackend();
  const router = useRouter();
  useVisiblePolling(refresh ?? (() => router.refresh()), backend === "playaos");
  const retryCountRef = useRef(0);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const mountedRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const subscribe = useCallback(
    (supabase: SupabaseClient) => {
      if (!mountedRef.current) return;

      // Clean up previous channel if any
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }

      const channel = createChannel(supabase);
      channelRef.current = channel;

      channel.subscribe((status, err) => {
        if (!mountedRef.current) return;

        if (status === "SUBSCRIBED") {
          retryCountRef.current = 0;
          // Cancel any pending retry timer (channel recovered on its own)
          if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
          }
          return;
        }

        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          if (retryCountRef.current >= MAX_RETRIES) {
            logWarning(`Realtime channel "${name}" failed after ${MAX_RETRIES} retries — giving up`, {
              action: "useRealtimeChannel",
              extra: { channel: name, status, error: err?.message },
            });
            return;
          }

          retryCountRef.current++;
          const delay = Math.min(BASE_DELAY_MS * 2 ** (retryCountRef.current - 1), MAX_DELAY_MS);

          // Clear any existing retry timer to prevent stacking
          if (timerRef.current) {
            clearTimeout(timerRef.current);
          }

          // Refresh JWT then reconnect
          timerRef.current = setTimeout(async () => {
            if (!mountedRef.current) return;
            try {
              const { error: refreshError } = await supabase.auth.refreshSession();
              if (refreshError) {
                logWarning(`Realtime channel "${name}" session refresh failed`, {
                  action: "useRealtimeChannel",
                  extra: { channel: name, error: refreshError.message },
                });
              }
            } catch (refreshErr) {
              logWarning(`Realtime channel "${name}" session refresh threw`, {
                action: "useRealtimeChannel",
                extra: {
                  channel: name,
                  error: refreshErr instanceof Error ? refreshErr.message : String(refreshErr),
                },
              });
            }
            subscribe(supabase);
          }, delay);
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are caller-controlled
    [name, createChannel, ...deps],
  );

  useEffect(() => {
    if (backend === "playaos") return;
    mountedRef.current = true;
    retryCountRef.current = 0;

    const supabase = createClient();
    subscribe(supabase);

    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [subscribe, backend]);
}
