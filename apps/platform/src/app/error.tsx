"use client";

import Link from "next/link";

import { Button, Card } from "@playaos/ui-kit";

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function PlatformError({ error, reset }: ErrorProps) {
  return (
    <div className="mx-auto max-w-md py-12">
      <Card
        title="Something went wrong"
        subtitle="An unexpected error occurred while loading this page."
        className="shadow-sm"
      >
        <p className="text-base-content/70 text-sm">
          Try again, or head back to your organizations. If the problem persists, share the support code below.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-base-content/50 text-xs">Support code: {error.digest}</p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={reset}>
            Try again
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/orgs">Back to organizations</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}
