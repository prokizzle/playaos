"use client";

import { useEffect, useRef, useState } from "react";

import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";

interface UseRealtimeTableOptions<T extends Record<string, unknown>> {
  /** Supabase table name to subscribe to */
  table: string;
  /** Database schema (default: "public") */
  schema?: string;
  /** Primary key field for merging (default: "id") */
  primaryKey?: keyof T & string;
  /** Initial data from Server Component or fetch */
  initialData: T[];
  /** Optional filter — only receive changes matching this column/value */
  filter?: { column: string; value: string };
  /** Whether the subscription is active */
  enabled?: boolean;
  /**
   * Cap the internal buffer at this many most-recent rows. Useful for
   * signal-only consumers (e.g. "did anything change?" notifiers) that
   * would otherwise hold every INSERT for the lifetime of the page.
   */
  maxBuffer?: number;
}

/**
 * Subscribe to Supabase Realtime Postgres Changes and maintain local state.
 *
 * Handles INSERT (append), UPDATE (replace by PK), DELETE (remove by PK)
 * automatically. Deduplicates INSERTs by primary key.
 *
 * Usage:
 * ```tsx
 * const signups = useRealtimeTable({
 *   table: "shift_signups",
 *   initialData: serverSignups,
 *   filter: { column: "shift_id", value: shiftId },
 * });
 * ```
 */
export function useRealtimeTable<T extends Record<string, unknown>>({
  table,
  schema = "public",
  primaryKey = "id",
  initialData,
  filter,
  enabled = true,
  maxBuffer,
}: UseRealtimeTableOptions<T>): T[] {
  const [data, setData] = useState<T[]>(initialData);
  const supabaseRef = useRef(createBrowserSupabaseClient());

  // Sync state when initialData reference changes (e.g. on navigation or server re-fetch)
  const prevInitialDataRef = useRef(initialData);
  useEffect(() => {
    if (initialData !== prevInitialDataRef.current) {
      prevInitialDataRef.current = initialData;
      setData(initialData);
    }
  }, [initialData]);

  // Extract primitives from filter to stabilize effect dependencies
  const filterColumn = filter?.column;
  const filterValue = filter?.value;

  useEffect(() => {
    if (!enabled) return;

    const supabase = supabaseRef.current;
    const channelName = filterColumn ? `${table}:${filterColumn}=${filterValue}` : `${table}:all`;
    // Guard against in-flight Realtime callbacks calling setState after unmount.
    // removeChannel stops the subscription but doesn't synchronously cancel
    // already-dispatched payloads.
    const controller = new AbortController();

    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema,
          table,
          ...(filterColumn ? { filter: `${filterColumn}=eq.${filterValue}` } : {}),
        },
        (payload: RealtimePostgresChangesPayload<T>) => {
          if (controller.signal.aborted) return;
          setData((prev) => {
            switch (payload.eventType) {
              case "INSERT": {
                const newRow = payload.new as T;
                // Deduplicate by primary key
                if (prev.some((row) => row[primaryKey] === newRow[primaryKey])) {
                  return prev;
                }
                const next = [...prev, newRow];
                // Cap the buffer for signal-only consumers — drop oldest rows.
                if (maxBuffer != null && next.length > maxBuffer) {
                  return next.slice(next.length - maxBuffer);
                }
                return next;
              }
              case "UPDATE": {
                const updated = payload.new as T;
                return prev.map((row) => (row[primaryKey] === updated[primaryKey] ? updated : row));
              }
              case "DELETE": {
                const deleted = payload.old as Partial<T>;
                return prev.filter((row) => row[primaryKey] !== deleted[primaryKey]);
              }
              default:
                return prev;
            }
          });
        },
      )
      .subscribe();

    return () => {
      controller.abort();
      supabase.removeChannel(channel);
    };
  }, [table, schema, primaryKey, filterColumn, filterValue, enabled, maxBuffer]);

  return data;
}
