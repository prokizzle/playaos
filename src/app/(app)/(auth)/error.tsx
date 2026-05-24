"use client";

import { useEffect } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";

export default function AuthError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    logError(error, { action: "auth-route-error" });
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4">
      <div className="max-w-md text-center">
        <h1 className="mb-4 font-bold text-4xl">Authentication Error</h1>
        <p className="mb-6 text-base-content/60">
          We encountered an error during authentication. Please try again or contact support if the problem persists.
        </p>
        <div className="flex justify-center gap-4">
          <button type="button" onClick={reset} className="btn btn-primary">
            Try again
          </button>
          <a href="/login" className="btn btn-outline">
            Back to login
          </a>
        </div>
      </div>
    </div>
  );
}
