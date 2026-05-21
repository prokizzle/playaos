"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";

import { useRouter } from "next/navigation";

import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";

interface UseRealtimeRefreshOptions {
  /** Supabase table(s) to subscribe to */
  tables: { table: string; filter?: { column: string; value: string } }[];
  /** Whether the subscription is active */
  enabled?: boolean;
  /** Debounce interval in ms (default: 1000) */
  debounceMs?: number;
}

/**
 * Subscribe to Supabase Realtime and trigger router.refresh() on changes.
 *
 * Use this instead of useRealtimeTable when the server-rendered data is
 * enriched (joins, computed fields) and can't be reconstructed from raw
 * Realtime payloads. The refresh re-runs the Server Component to get
 * fresh enriched data.
 *
 * Features:
 * - Debounced refresh (batches rapid changes into one)
 * - Visibility-gated (skips refresh when tab is backgrounded)
 * - Lazy Supabase client initialization
 *
 * Usage:
 * ```tsx
 * useRealtimeRefresh({
 *   tables: [
 *     { table: "applications", filter: { column: "id", value: applicationId } },
 *     { table: "application_audit_logs", filter: { column: "application_id", value: applicationId } },
 *   ],
 * });
 * ```
 */
export function useRealtimeRefresh({ tables, enabled = true, debounceMs = 1000 }: UseRealtimeRefreshOptions) {
  const router = useRouter();
  // Lazy init: only create the client once on first access
  const supabaseRef = useRef<ReturnType<typeof createBrowserSupabaseClient> | null>(null);
  const getSupabase = useCallback(() => {
    if (!supabaseRef.current) {
      supabaseRef.current = createBrowserSupabaseClient();
    }
    return supabaseRef.current;
  }, []);

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRefreshRef = useRef(false);

  // Ref for tables — avoids resubscription when callers pass a new array reference
  const tablesRef = useRef(tables);
  tablesRef.current = tables;

  // Stable key for effect dependency — short deterministic channel name.
  // Memoized off `tables` (not the ref) so we re-derive only when the input
  // actually changes by content, not every render.
  const tablesKey = useMemo(
    () => tables.map((t) => (t.filter ? `${t.table}:${t.filter.column}=${t.filter.value}` : t.table)).join("+"),
    [tables],
  );

  useEffect(() => {
    if (!enabled || tablesRef.current.length === 0) return;

    const supabase = getSupabase();
    const channelName = `refresh:${tablesKey}`;
    const channel = supabase.channel(channelName);

    // Visibility-gated refresh: skip when tab is backgrounded, refresh on return
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        router.refresh();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    for (const { table, filter } of tablesRef.current) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          ...(filter ? { filter: `${filter.column}=eq.${filter.value}` } : {}),
        },
        () => {
          // Debounce: batch rapid changes into one refresh
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(() => {
            if (document.visibilityState === "visible") {
              router.refresh();
            } else {
              // Tab is backgrounded — mark pending, refresh on return
              pendingRefreshRef.current = true;
            }
          }, debounceMs);
        },
      );
    }

    channel.subscribe();

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      supabase.removeChannel(channel);
    };
  }, [tablesKey, enabled, debounceMs, router, getSupabase]);
}
