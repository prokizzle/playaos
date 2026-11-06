"use client";

import { useEffect } from "react";

import Link from "next/link";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, Card } from "@playaos/ui-kit";

export default function AdminEventsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    logError(error, { action: "adminEventsPage", extra: { digest: error.digest } });
  }, [error]);

  return (
    <Card title="Events could not load">
      <div className="space-y-4">
        <p className="text-base-content/70">Something went wrong while loading this event. Please try again.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={reset} type="button" variant="primary">
            Try again
          </Button>
          <Link className="btn btn-ghost" href="/admin/events" prefetch={false}>
            All events
          </Link>
        </div>
      </div>
    </Card>
  );
}
