"use client";

import { useEffect } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";

/**
 * Global error handlers for uncaught errors and unhandled promise rejections.
 * Must be mounted in the root layout to capture all client-side errors.
 */
export function GlobalErrorHandlers() {
  useEffect(() => {
    // Catch synchronous errors that escape React error boundaries
    const handleError = (event: ErrorEvent) => {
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
