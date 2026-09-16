"use client";

import { useState, useTransition } from "react";

import type { FlaggedListing } from "@playa-os/db";
import { Button } from "@playaos/ui-kit";

import { type ModerateResult, moderateAction } from "./actions";

/** Next signals redirect()/notFound() by throwing an error carrying a `NEXT_*` digest — never swallow it. */
function isNextNavigationError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "digest" in err &&
    typeof (err as { digest: unknown }).digest === "string" &&
    (err as { digest: string }).digest.startsWith("NEXT_")
  );
}

export function ModerationQueue({ items }: { items: FlaggedListing[] }) {
  if (items.length === 0) {
    return <p className="mt-6 text-base-content/60">No flagged listings — the queue is clear.</p>;
  }
  return (
    <div className="mt-6 overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Listing</th>
            <th>Status</th>
            <th>Scope</th>
            <th className="text-right">Flags</th>
            <th>Reasons</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <ModerationRow key={item.id} item={item} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModerationRow({ item }: { item: FlaggedListing }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (action: "restore" | "remove") => {
    setError(null);
    startTransition(async () => {
      try {
        const result: ModerateResult = await moderateAction(item.id, action);
        if (!result.ok) setError(result.error);
      } catch (err) {
        // Let Next's redirect/notFound control-flow propagate; surface anything else in-place.
        if (isNextNavigationError(err)) throw err;
        setError("Something went wrong. Please try again.");
      }
    });
  };

  return (
    <tr data-testid={`moderation-row-${item.id}`}>
      <td className="max-w-xs truncate font-medium">{item.title}</td>
      <td>
        <span className={`badge badge-sm ${item.status === "hidden" ? "badge-warning" : "badge-ghost"}`}>
          {item.status}
        </span>
      </td>
      <td className="text-xs">{item.scope}</td>
      <td className="text-right tabular-nums">{item.flagCount}</td>
      <td className="text-xs">{item.reasons.join(", ")}</td>
      <td className="whitespace-nowrap text-right">
        <Button type="button" variant="ghost" size="sm" onClick={() => run("restore")} disabled={isPending}>
          Restore
        </Button>
        <Button type="button" variant="error" size="sm" onClick={() => run("remove")} disabled={isPending}>
          Remove
        </Button>
        {error ? <span className="ml-2 text-error text-xs">{error}</span> : null}
      </td>
    </tr>
  );
}
