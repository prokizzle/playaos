"use client";

import { useEffect, useState } from "react";

import { ReportProblemButton } from "@/components/report-problem-button";
import { logError } from "@/lib/errors/logger";

export default function PublicError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [eventId, setEventId] = useState<string>();

  useEffect(() => {
    setEventId(logError(error, { action: "public-route-error" }));
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4">
      <div className="max-w-md text-center">
        <h1 className="mb-4 font-bold text-4xl">Something went wrong</h1>
        <p className="mb-6 text-muted-foreground">We encountered an error while loading this page. Please try again.</p>
        <button
          type="button"
          onClick={reset}
          className="rounded-md bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
        >
          Try again
        </button>
        <ReportProblemButton eventId={eventId} className="mt-4 block w-full text-sm underline" />
      </div>
    </div>
  );
}
