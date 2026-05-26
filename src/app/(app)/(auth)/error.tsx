"use client";

import { useEffect } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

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
          <Button variant="primary" onClick={reset}>
            Try again
          </Button>
          <Button asChild variant="outline">
            <a href="/login">Back to login</a>
          </Button>
        </div>
      </div>
    </div>
  );
}
