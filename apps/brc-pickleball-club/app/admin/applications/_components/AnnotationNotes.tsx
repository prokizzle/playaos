"use client";

import { useEffect, useRef, useActionState } from "react";
import { addAnnotationNote, type AddNoteState } from "../annotation-actions";

const INITIAL: AddNoteState = { status: "idle" };

export function AnnotationNotes({
  applicationId,
  notes,
}: {
  applicationId: string;
  notes: { id: string; authorName: string | null; body: string; createdAt: string }[];
}) {
  const [state, action, pending] = useActionState(addAnnotationNote, INITIAL);
  const formRef = useRef<HTMLFormElement>(null);
  // Derive the form key from notes length so a successful submit (which
  // triggers revalidatePath → more notes) remounts the form with a fresh
  // textarea, even for two consecutive "success" states from useActionState.
  const formKey = `f-${notes.length}`;

  useEffect(() => {
    if (state.status === "success" && formRef.current) {
      formRef.current.reset();
    }
  }, [state.status]);

  return (
    <div>
      {notes.length > 0 && (
        <div className="mb-4 space-y-2">
          {notes.map((n) => (
            <div key={n.id} className="text-sm">
              <div className="flex items-baseline gap-2">
                <span className="font-medium text-court">{n.authorName ?? "—"}</span>
                <span className="text-xs text-court/40">
                  {new Date(n.createdAt).toLocaleDateString()}
                </span>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-court/80">{n.body}</p>
            </div>
          ))}
        </div>
      )}

      {notes.length === 0 && (
        <p className="mb-3 text-sm text-court/40">No notes yet.</p>
      )}

      <form key={formKey} ref={formRef} action={action}>
        <input type="hidden" name="applicationId" value={applicationId} />
        <textarea
          name="body"
          rows={3}
          required
          maxLength={2000}
          placeholder="Add a note…"
          className="w-full rounded-md border border-court/20 bg-white px-3 py-2 text-sm text-court placeholder:text-court/30"
        />
        <div className="mt-2 flex items-center gap-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-court px-3 py-1.5 text-xs text-cream hover:bg-court/90 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Add note"}
          </button>
          {state.status === "error" && (
            <span className="text-xs text-error">{state.reason}</span>
          )}
        </div>
      </form>
    </div>
  );
}
