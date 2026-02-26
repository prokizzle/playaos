"use client";

import { useEffect } from "react";

import { logError } from "@/lib/errors/logger";

export default function PublicError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    logError(error, { action: "public-route-error" });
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
      </div>
    </div>
  );
}
