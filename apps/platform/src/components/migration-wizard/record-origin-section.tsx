"use client";

import { useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";

import type { RecordOriginResult } from "@/app/orgs/[orgId]/migration/origin-action";

/** The bound "Record source project" action. */
export type RecordOrigin = (input: { sessionHandle: string }) => Promise<RecordOriginResult>;

export const RECORD_ORIGIN_FAILED =
  "The request to record the source project failed before it returned. Reload this page to see whether it was recorded.";

/** What the operator reads after recording the source project. */
export function originMessage(result: RecordOriginResult): string {
  switch (result.outcome) {
    case "recorded":
      return `Recorded ${result.origin} as this organization's source project. Imports and finalize can now check against it.`;
    case "origin_recorded":
      return `This organization's source project is already recorded as ${result.recorded}. It is never changed. Nothing changed.`;
    case "nothing_imported":
      return "This organization has no imported rows yet. Its first import records the source project. Nothing changed.";
    case "source_project_mismatch":
      return `An imported year recorded ${result.recorded} as its source project, not the one connected. Nothing changed. Connect ${result.recorded}, then record it.`;
    case "busy":
      return "An import or finalize is already running for this organization. Try again when it ends.";
    case "lease_lost":
      return "The request lost the organization's import lease: it was cleared or expired. Nothing changed. Try again.";
    case "error":
      return result.error;
  }
}

/**
 * "Record source project" (playa-0i3qp.11.5.13 PR 2b): for an org imported before its origin was
 * recorded, which every later import refuses (`origin_unrecorded`). It binds the connected project
 * once and never rebinds; the server refuses an org that already has one.
 */
export function RecordOriginSection({
  sessionHandle,
  recordOrigin,
  onRecorded,
}: {
  sessionHandle: string;
  recordOrigin: RecordOrigin;
  onRecorded(): void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const record = () => {
    startTransition(async () => {
      try {
        const result = await recordOrigin({ sessionHandle });
        setMessage(originMessage(result));
        if (result.ok) onRecorded();
      } catch {
        setMessage(RECORD_ORIGIN_FAILED);
      }
    });
  };

  return (
    <section className="mt-6 border-base-300 border-t pt-4" aria-labelledby="record-origin-heading">
      <h3 id="record-origin-heading" className="font-semibold text-sm">
        Source project not recorded?
      </h3>
      <p className="mt-1 text-base-content/70 text-sm">
        An organization imported before the import recorded its source project is refused further imports. Connect the
        project it was imported from, then record it. A recorded source project is never changed.
      </p>
      {message ? (
        <div className="alert alert-info mt-3" role="status">
          {message}
        </div>
      ) : null}
      <Button type="button" variant="secondary" className="mt-3" onClick={record} disabled={isPending}>
        {isPending ? "Recording…" : "Record connected project as source"}
      </Button>
    </section>
  );
}
