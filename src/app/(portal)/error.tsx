"use client";

import { useEffect } from "react";

import { logError } from "@/lib/errors/logger";

export default function PortalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Only redirect to login for session-related errors, not "profile not found"
    const isSessionError =
      error.message?.includes("not authenticated") ||
      error.message?.includes("session") ||
      error.message?.includes("NEXT_REDIRECT");

    const isProfileMissing = error.message?.includes("Profile not found");

    if (isSessionError && !isProfileMissing) {
      window.location.href = "/login";
      return;
    }

    logError(error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-8">
      <h2 className="font-bold text-2xl">Something went wrong</h2>
      <p className="text-base-content/60">An unexpected error occurred. Try again or head back to login.</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" onClick={reset}>
          Try again
        </button>
        <a href="/login" className="btn btn-outline">
          Go to Login
        </a>
      </div>
    </div>
  );
}
