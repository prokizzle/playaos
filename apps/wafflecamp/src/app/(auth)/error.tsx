"use client";

import { useEffect, useState } from "react";

import { ReportProblemButton } from "@/components/report-problem-button";
import { logError } from "@/lib/errors/logger";

export default function AuthError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [eventId, setEventId] = useState<string>();

  useEffect(() => {
    setEventId(logError(error, { action: "auth-route-error" }));
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4">
      <div className="max-w-md text-center">
        <h1 className="mb-4 font-bold text-4xl">Authentication Error</h1>
        <p className="mb-6 text-muted-foreground">
          We encountered an error during authentication. Please try again or contact support if the problem persists.
        </p>
        <div className="flex justify-center gap-4">
          <button
            type="button"
            onClick={reset}
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
          >
            Try again
          </button>
          <a href="/login" className="rounded-md border border-border px-4 py-2 hover:bg-accent">
            Back to login
          </a>
          <ReportProblemButton
            eventId={eventId}
            className="rounded-md border border-border px-4 py-2 hover:bg-accent"
          />
        </div>
      </div>
    </div>
  );
}
