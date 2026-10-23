"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <main className="mx-auto max-w-xl px-5 py-20 text-center">
      <h1 className="font-display text-3xl text-court-dark">
        Something went wrong
      </h1>
      <p className="mt-4 text-court-dark/80">
        We couldn’t load this page. Please try again in a moment.
      </p>
      <button
        type="button"
        onClick={retry}
        className="mt-6 inline-flex items-center gap-2 rounded-md bg-sunset px-6 py-3 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover transition-colors"
      >
        Retry this page
      </button>
      <p className="mt-4 text-sm text-dust">
        If this keeps happening, refresh the page or try again in a minute.
      </p>
    </main>
  );
}
