"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";

export default function ErrorPage({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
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
        This usually happens when a new version of the site was just deployed.
        Refreshing the page should fix it.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center gap-2 rounded-md bg-sunset px-6 py-3 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover transition-colors"
      >
        Refresh the page
      </Link>
      <p className="mt-4 text-sm text-dust">
        If this keeps happening, refresh the page or try again in a minute.
      </p>
    </main>
  );
}
