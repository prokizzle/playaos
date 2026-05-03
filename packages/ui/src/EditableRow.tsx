"use client";

import { type FormEvent, type ReactNode, useState } from "react";

export interface EditableRowActions {
  /**
   * Called when the edit form submits.
   * - Return `{ error }` to keep edit mode open with the message surfaced.
   * - Return `{}` for success.
   * - Return `undefined` (or `void`) to signal a no-op (e.g. consumer-side
   *   guard short-circuited): the molecule will NOT clear the prior
   *   `saveState.error` so the user keeps their context.
   * - Throw to surface the message via `e.message` and clear the pending
   *   state.
   */
  update: (formData: FormData) => Promise<{ error?: string } | undefined>;
  /**
   * Called when the delete handler runs. Same return semantics as
   * `update`. Optional — omit when the row has no Delete affordance
   * (e.g. payment rows that only support edit + status changes). When
   * omitted, `deleteState.run` is a no-op and `isPending`/`error` stay
   * at their initial values; the consumer's `display` render-prop just
   * doesn't wire a Delete button.
   *
   * The most common no-op case for the wrapped `confirm()` pattern:
   *
   *   delete: async () => {
   *     if (!confirm("...")) return;  // undefined — no-op
   *     return baseActions.delete(id);
   *   }
   */
  delete?: () => Promise<{ error?: string } | undefined>;
}

export interface EditableRowDisplayState {
  /** Switch to edit mode. Wire to an Edit button's `onClick`. */
  startEdit: () => void;
  /**
   * Wire to a Delete button: `loading={deleteState?.isPending}`,
   * `onClick={deleteState?.run}`. Present only when `actions.delete` is
   * provided — `undefined` when omitted. The TypeScript narrow lets
   * consumers without a Delete handler get a compile-time error if
   * they accidentally wire a Delete button to a missing handler.
   */
  deleteState?: {
    isPending: boolean;
    run: () => void;
    error: string | null;
  };
}

export interface EditableRowEditState {
  /** Wire to the form: `<form onSubmit={saveState.onSubmit}>`. The Save button gets `loading={saveState.isPending}`. */
  saveState: {
    isPending: boolean;
    onSubmit: (event: FormEvent<HTMLFormElement>) => void;
    error: string | null;
  };
  /** Switch back to display mode and clear save errors. Wire to a Cancel button's `onClick`. */
  cancel: () => void;
}

export interface EditableRowProps {
  actions: EditableRowActions;
  /** Render display-mode cells (rendered as children of the `<tr>`). */
  display: (state: EditableRowDisplayState) => ReactNode;
  /** Render edit-mode cells — typically a single `<td colSpan>` containing a `<form>`. */
  edit: (state: EditableRowEditState) => ReactNode;
  /** className applied to the wrapping `<tr>`. */
  className?: string;
}

/**
 * State machine + `<tr>` wrapper for an editable table row. Owns the
 * `editing` / `saving` / `deleting` / `error` state quartet that
 * recurs on every editable row in the portal; consumers supply the
 * cell layout via render props.
 *
 * The molecule stays opinionated about state, not layout. It does NOT
 * decide cell count, colSpan, button placement, or error styling —
 * those live in `display(...)` and `edit(...)`.
 *
 * Display mode renders `display(...)` cells inside the `<tr>`; edit mode
 * renders `edit(...)` cells (typically a single `<td colSpan={N}>` with a
 * form). On successful submit the row returns to display mode; on error
 * it stays in edit mode and the error surfaces via `saveState.error`.
 *
 * Delete normally unmounts the row on success (parent rerender); only an
 * error keeps it visible, surfaced via `deleteState.error`. The molecule
 * doesn't ship a confirmation primitive — wrap your `delete` callback if
 * you need confirmation:
 *
 *   delete: async () => {
 *     if (!confirm("...")) return undefined;  // no-op — preserve any prior deleteError
 *     return baseActions.delete(id);
 *   }
 */
export function EditableRow({ actions, display, edit, className }: EditableRowProps) {
  const [editing, setEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // All mode transitions clear BOTH error states so a stale message from
  // a prior op (e.g. failed delete) doesn't resurface after the user
  // navigates through edit→save→display. Each error is fresh per attempt.
  // Mode flips are blocked while a save/delete is in flight to prevent
  // silent state loss (a pending error landing in a hidden mode).
  function startEdit() {
    if (isSaving || isDeleting) return;
    setEditing(true);
    setSaveError(null);
    setDeleteError(null);
  }

  function cancel() {
    if (isSaving || isDeleting) return;
    setEditing(false);
    setSaveError(null);
    setDeleteError(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    const formData = new FormData(event.currentTarget);
    // Wrap in try/catch/finally so a rejected promise (network error,
    // unhandled server exception, etc.) doesn't leave the row frozen
    // with `isSaving: true`. Surface the throw as a save error and let
    // the consumer retry.
    try {
      const result = await actions.update(formData);
      // `undefined` means no-op (consumer-side guard); leave error state
      // untouched so the user keeps their context.
      if (result === undefined) return;
      if (result.error) {
        setSaveError(result.error);
      } else {
        setSaveError(null);
        setEditing(false);
        // Successful save returns to display mode — clear any stale
        // delete error from a prior attempt.
        setDeleteError(null);
      }
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "An unexpected error occurred");
    } finally {
      setIsSaving(false);
    }
  }

  async function runDelete() {
    // No delete handler configured — `deleteState.run` is a no-op so
    // consumers without a Delete affordance can omit `actions.delete`
    // entirely without runtime errors.
    if (!actions.delete) return;
    setIsDeleting(true);
    try {
      const result = await actions.delete();
      // `undefined` means no-op (e.g. confirm() cancelled); leave error
      // state untouched so a prior failed-delete message stays visible.
      if (result === undefined) return;
      if (result.error) {
        setDeleteError(result.error);
      } else {
        setDeleteError(null);
      }
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "An unexpected error occurred");
    } finally {
      setIsDeleting(false);
    }
  }

  // Pass `deleteState` only when a delete handler is configured. Omitted
  // (undefined) otherwise so consumers without delete get a compile-time
  // error if they try to wire `deleteState.run` to a button.
  const deleteState = actions.delete ? { isPending: isDeleting, run: runDelete, error: deleteError } : undefined;

  return (
    <tr className={className}>
      {editing
        ? edit({
            saveState: { isPending: isSaving, onSubmit, error: saveError },
            cancel,
          })
        : display({ startEdit, deleteState })}
    </tr>
  );
}
