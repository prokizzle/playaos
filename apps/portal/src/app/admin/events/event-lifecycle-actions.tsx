"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { EventActionResult, EventSummary } from "./event-form-input";

export interface EventLifecycleActionsProps {
  eventId: string;
  /** Computed on the server from the event's status; a disallowed transition shows no button. */
  canPublish: boolean;
  canArchive: boolean;
  actions: {
    publish: (eventId: string) => Promise<EventActionResult<EventSummary>>;
    archive: (eventId: string) => Promise<EventActionResult<EventSummary>>;
  };
}

/** Publish or archive one event. Archiving cannot be undone, so it asks for a second click. */
export function EventLifecycleActions({ eventId, canPublish, canArchive, actions }: EventLifecycleActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmingArchive, setConfirmingArchive] = useState(false);

  if (!canPublish && !canArchive) return null;

  function run(action: (eventId: string) => Promise<EventActionResult<EventSummary>>) {
    setError(null);
    startTransition(async () => {
      const result = await action(eventId);
      setConfirmingArchive(false);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {error ? (
        <div className="alert alert-error text-sm" role="alert">
          <span>{error}</span>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canPublish ? (
          <Button disabled={isPending} onClick={() => run(actions.publish)} type="button" variant="primary">
            Publish event
          </Button>
        ) : null}
        {canArchive && !confirmingArchive ? (
          <Button disabled={isPending} onClick={() => setConfirmingArchive(true)} type="button" variant="outline">
            Archive event
          </Button>
        ) : null}
        {canArchive && confirmingArchive ? (
          <>
            <Button disabled={isPending} onClick={() => run(actions.archive)} type="button" variant="error">
              Confirm archive
            </Button>
            <Button disabled={isPending} onClick={() => setConfirmingArchive(false)} type="button" variant="ghost">
              Keep event
            </Button>
          </>
        ) : null}
      </div>
      {canArchive && confirmingArchive ? (
        <p className="text-base-content/70 text-sm">An archived event is read-only and cannot be reopened.</p>
      ) : null}
    </div>
  );
}
