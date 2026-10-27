"use client";

import { useEffect, useRef } from "react";

import { logError } from "@/lib/errors/logger";

/** Refresh real query/server data with the accepted visible-page latency. */
export function useVisiblePolling(refresh: () => unknown, enabled: boolean) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    let refreshing = false;
    let pending = false;
    const reportError = (error: unknown) => {
      if (stopped || (error instanceof DOMException && error.name === "AbortError")) return;
      logError(error, { action: "visiblePolling" });
    };
    const run = () => {
      if (stopped || document.visibilityState !== "visible" || !navigator.onLine) return;
      if (refreshing) {
        pending = true;
        return;
      }
      refreshing = true;
      try {
        const result = refreshRef.current();
        if (result instanceof Promise) {
          void result.catch(reportError).finally(() => {
            refreshing = false;
            if (pending) {
              pending = false;
              run();
            }
          });
        } else refreshing = false;
      } catch (error) {
        refreshing = false;
        reportError(error);
      }
    };
    const visibility = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (document.visibilityState === "visible") {
        run();
        timer = setInterval(run, 15000);
      }
    };
    if (document.visibilityState === "visible") timer = setInterval(run, 15000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", run);
    window.addEventListener("online", run);
    window.addEventListener("playaos:write", run);
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", run);
      window.removeEventListener("online", run);
      window.removeEventListener("playaos:write", run);
    };
  }, [enabled]);
}
