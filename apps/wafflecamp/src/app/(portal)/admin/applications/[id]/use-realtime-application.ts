"use client";

import { useCallback, useEffect, useRef } from "react";

import { useRouter } from "next/navigation";

import type { SupabaseClient } from "@supabase/supabase-js";

import { useRealtimeChannel } from "@/hooks/use-realtime-channel";

const DEBOUNCE_MS = 300;

/**
 * Subscribe to realtime changes for a single application and its audit logs.
 * On any change, triggers a Next.js router refresh to re-fetch server data.
 *
 * Replaces the previous PollRefresh (setInterval + router.refresh) which
 * collided with in-flight server actions causing "unexpected response" errors.
 *
 * Refreshes are debounced (300ms) so that a transaction updating both the
 * application row and inserting an audit log only triggers one refresh.
 * Refreshes are skipped when the tab is hidden; a single refresh fires
 * when the tab becomes visible again if any events arrived while hidden.
 */
export function useRealtimeApplication(applicationId: string) {
  const router = useRouter();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef(false);

  // Debounced, visibility-aware refresh
  const scheduleRefresh = useCallback(() => {
    if (document.visibilityState !== "visible") {
      pendingRef.current = true;
      return;
    }
    // Coalesce rapid-fire events into a single refresh
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      router.refresh();
    }, DEBOUNCE_MS);
  }, [router]);

  // Flush pending refresh when tab becomes visible
  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === "visible" && pendingRef.current) {
        pendingRef.current = false;
        router.refresh();
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [router]);

  const createChannel = useCallback(
    (supabase: SupabaseClient) =>
      supabase
        .channel(`application-${applicationId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "applications", filter: `id=eq.${applicationId}` },
          scheduleRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "application_audit_logs",
            filter: `application_id=eq.${applicationId}`,
          },
          scheduleRefresh,
        ),
    [applicationId, scheduleRefresh],
  );

  useRealtimeChannel({
    name: `application-${applicationId}`,
    createChannel,
    deps: [applicationId],
  });
}
