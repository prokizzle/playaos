"use client";

import { startTransition, useActionState, useState } from "react";

import type { MemberChecklistItem } from "@playa-os/portal-data/members/event-checklist";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Badge, Button } from "@playaos/ui-kit";

export interface PreparationChecklistActions {
  complete: (requirementId: string, requirementVersion: number) => Promise<Result<void>>;
}

interface PreparationChecklistProps {
  items: MemberChecklistItem[];
  /** Shown above the items; must say the checklist is not a legal waiver. */
  notice: string;
  readOnly: boolean;
  /** Pre-formatted completion times, keyed by item id (formatted on the server in the event's zone). */
  completedLabels: Record<string, string>;
  actions: PreparationChecklistActions;
}

interface ChecklistState {
  message: string | null;
  error: string | null;
}

const IDLE: ChecklistState = { message: null, error: null };

/**
 * The volunteer's preparation checklist. Acknowledging an item records that they read or did it,
 * with the time and the item version. It is not a waiver signature.
 */
export function PreparationChecklist({ items, notice, readOnly, completedLabels, actions }: PreparationChecklistProps) {
  const [state, acknowledge, isPending] = useActionState<ChecklistState, MemberChecklistItem>(
    async (_previous, item) => {
      try {
        const result = await actions.complete(item.id, item.templateVersion);
        if (!result.success) return { message: null, error: result.error };
        return { message: `Saved: ${item.title}.`, error: null };
      } catch {
        return { message: null, error: "Could not save this item. Please try again." };
      }
    },
    IDLE,
  );
  // Which item the in-flight request is for, so only that button shows the busy label.
  const [activeId, setActiveId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <p className="text-base-content/70 text-sm">{notice}</p>
      {readOnly && <p className="text-base-content/70 text-sm">This event is archived. The checklist is read-only.</p>}
      {items.length === 0 ? (
        <p className="text-base-content/70 text-sm">The organizers have not added any preparation items yet.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-base-300 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{item.title}</h3>
                <Badge tone={item.required ? "primary" : "ghost"} size="sm">
                  {item.required ? "Required" : "Optional"}
                </Badge>
              </div>
              {item.description && (
                <p className="mt-1 whitespace-pre-line text-base-content/70 text-sm">{item.description}</p>
              )}
              <div className="mt-3">
                {item.completed ? (
                  <p className="text-sm text-success">
                    Done{completedLabels[item.id] ? ` · ${completedLabels[item.id]}` : ""}
                  </p>
                ) : item.completionMode === "admin_confirm" ? (
                  <p className="text-base-content/70 text-sm">An organizer confirms this item.</p>
                ) : item.selfCompletable ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={isPending && activeId === item.id}
                    loadingLabel="Saving…"
                    disabled={isPending}
                    onClick={() => {
                      setActiveId(item.id);
                      startTransition(() => acknowledge(item));
                    }}
                  >
                    I have read or done this
                  </Button>
                ) : (
                  <p className="text-base-content/70 text-sm">Not done</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p role="status" aria-live="polite" className="text-sm">
        {state.message}
      </p>
      {state.error && (
        <p role="alert" className="text-error text-sm">
          {state.error}
        </p>
      )}
    </div>
  );
}
