"use client";

import { useEffect } from "react";

import { logError } from "@/lib/errors/logger";

export default function PortalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Expected auth errors are handled by the portal layout (shows <NotAMember /> or redirects).
    // Don't log these — they're normal control flow, not bugs.
    const isExpectedAuthError =
      error.message?.includes("Not authenticated") ||
      error.message?.includes("No organization context") ||
      error.message?.includes("Organization not found") ||
      error.message?.includes("Profile not found");

    if (isExpectedAuthError) {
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
