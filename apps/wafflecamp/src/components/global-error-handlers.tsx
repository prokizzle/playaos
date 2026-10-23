"use client";

import { useEffect } from "react";

import { isDomEventLike } from "@/lib/errors/dom-event";
import { logError } from "@/lib/errors/logger";
import { isStaleServerActionError } from "@/lib/errors/stale-server-action";

function getStringProp(value: unknown, prop: "name" | "message"): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const raw = record[prop];
  return typeof raw === "string" ? raw : undefined;
}

function isAbortError(value: unknown): boolean {
  const name = getStringProp(value, "name");
  if (name === "AbortError") return true;

  const message = typeof value === "string" ? value : getStringProp(value, "message");
  if (!message) return false;

  return (
    message.includes("signal is aborted") ||
    message.includes("The user aborted a request") ||
    message.includes("The operation was aborted")
  );
}

/** sessionStorage key marking that we already auto-reloaded once for a stale server action. */
const STALE_ACTION_RELOAD_KEY = "stale-action-reloaded";

/**
 * Reload the page at most once per browser session in response to a stale-server-action error.
 *
 * A stale action usually means the deployed bundle changed; one reload pulls the fresh client.
 * Reloading unconditionally risks an infinite loop if the error persists after reload (aggressive
 * caching, offline, repeated auto-triggered actions). Returns true if a reload was triggered;
 * false if we've already reloaded this session (or storage is unavailable) so the caller can fall
 * through to normal logging and the failure stays observable.
 */
function reloadOnceForStaleAction(): boolean {
  try {
    if (window.sessionStorage.getItem(STALE_ACTION_RELOAD_KEY)) {
      return false;
    }
    window.sessionStorage.setItem(STALE_ACTION_RELOAD_KEY, "1");
  } catch {
    // sessionStorage unavailable (private mode, etc.) — don't risk a reload loop.
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * Global error handlers for uncaught errors and unhandled promise rejections.
 * Must be mounted in the root layout to capture all client-side errors.
 */
export function GlobalErrorHandlers() {
  useEffect(() => {
    // Catch synchronous errors that escape React error boundaries
    const handleError = (event: ErrorEvent) => {
      if (isAbortError(event.error) || isAbortError(event.message)) return;

      if (isStaleServerActionError(event.error) || isStaleServerActionError(event.message)) {
        if (reloadOnceForStaleAction()) {
          event.preventDefault();
          return;
        }
        // Already auto-reloaded once this session — fall through to log so a persistent failure stays visible.
      }

      if (process.env.NODE_ENV === "production") {
        event.preventDefault(); // Prevent default browser error logging in production
      }
      logError(event.error || new Error(event.message), {
        action: "window.onerror",
        extra: {
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
        },
      });
    };

    // Catch unhandled promise rejections
    const handleRejection = (event: PromiseRejectionEvent) => {
      if (isAbortError(event.reason)) return;

      if (isStaleServerActionError(event.reason)) {
        if (reloadOnceForStaleAction()) {
          event.preventDefault();
          return;
        }
        // Already auto-reloaded once this session — fall through to log so a persistent failure stays visible.
      }

      // Dynamic import() failures reject with a DOM ErrorEvent, not an Error — not an app bug.
      if (isDomEventLike(event.reason)) {
        if (process.env.NODE_ENV === "production") event.preventDefault();
        return;
      }

      if (process.env.NODE_ENV === "production") {
        event.preventDefault(); // Prevent "Unhandled Promise Rejection" warnings in production
      }
      logError(event.reason, {
        action: "unhandledRejection",
        extra: {
          promise: event.promise,
        },
      });
    };

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);

    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);

  return null;
}
