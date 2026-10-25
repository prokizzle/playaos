"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";

import type { ApplicationAdmin, ApplicationWorkflowCapabilities } from "@playaos/api-client";
import {
  ActionButton,
  ActionForm,
  type AdminRecordActionResult,
  StatusTransition,
  useAdminRecordAction,
} from "@playaos/ui";
import { createPortal } from "react-dom";

type Target = ApplicationWorkflowCapabilities["transitions"][number]["to"];
export interface AdminApplicationActionsProps {
  application: Pick<ApplicationAdmin, "id" | "status" | "workflowCapabilities">;
  actions: {
    invite: (id: string) => Promise<AdminRecordActionResult>;
    transition: (id: string, to: Target, reason?: string) => Promise<AdminRecordActionResult>;
    addInterviewNote: (id: string, note: string) => Promise<AdminRecordActionResult>;
    reload: () => Promise<void>;
  };
  /** Share one record coordinator with adjacent annotation controls. */
  controller?: ReturnType<typeof useAdminRecordAction>;
  detailsHref?: string;
  visibleTransitions?: readonly Target[];
}

export function AdminApplicationActions(props: AdminApplicationActionsProps) {
  return <ApplicationActions key={props.application.id} {...props} />;
}
function ApplicationActions({
  application,
  actions,
  detailsHref,
  controller,
  visibleTransitions = ["approved", "rejected"],
}: AdminApplicationActionsProps) {
  const internalState = useAdminRecordAction({ ownerKey: application.id, reload: actions.reload });
  const state = controller ?? internalState;
  const caps = application.workflowCapabilities;
  const locked = state.busy || state.needsReload;
  const retryTrigger = useRef<HTMLButtonElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const noteDialog = useRef<HTMLDialogElement>(null);
  const noteTrigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [dialogMounted, setDialogMounted] = useState(false);
  useLayoutEffect(() => {
    setDialogMounted(true);
  }, []);
  const [noteOpen, setNoteOpen] = useState(false);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (restoreFocus.current && !noteOpen && !state.busy) {
      const target = noteTrigger.current;
      if (target?.isConnected && !target.disabled) target.focus();
      if (!target || document.activeElement !== target) (retryTrigger.current ?? menuTrigger.current)?.focus();
      restoreFocus.current = false;
    }
  }, [noteOpen, state.busy]);
  const feedback = (
    <>
      {state.error && (
        <p role="alert" className="text-error text-sm">
          {state.error}
        </p>
      )}
      {state.needsReload && (
        <button
          ref={retryTrigger}
          type="button"
          className="btn btn-outline btn-sm"
          disabled={state.busy}
          onClick={() => void state.retryRead()}
        >
          Retry refresh
        </button>
      )}
      {state.saved && !state.needsReload && (
        <p role="status" className="text-sm text-success">
          Changes saved.
        </p>
      )}
    </>
  );
  const closeNote = () => {
    restoreFocus.current = true;
    noteDialog.current?.close();
    setNoteOpen(false);
    noteTrigger.current?.focus();
  };
  async function perform(operation: () => Promise<AdminRecordActionResult>) {
    const result = await state.execute(operation);
    if (!result.ok) throw new Error(result.error);
  }
  const targets =
    caps?.transitions.filter((item) => item.enabled && visibleTransitions.includes(item.to)).map((item) => item.to) ??
    [];
  return (
    <div data-admin-application-id={application.id}>
      <div className="dropdown dropdown-end">
        <button
          ref={menuTrigger}
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label="Application actions"
          disabled={state.busy}
        >
          Actions
        </button>
        <ul className="dropdown-content menu z-10 w-56 rounded-box bg-base-100 p-2 shadow">
          {detailsHref && (
            <li>
              <a href={detailsHref}>View details</a>
            </li>
          )}
          {caps?.invite.enabled && (
            <li>
              <ActionButton
                action={() => perform(() => actions.invite(application.id))}
                disabled={locked}
                variant="ghost"
                size="sm"
              >
                {({ pending }) => (pending ? "Sending…" : "Send Interview Invite")}
              </ActionButton>
            </li>
          )}
          {targets.length > 0 && (
            <li>
              <StatusTransition
                applicationId={application.id}
                currentStatus={application.status ?? "unknown"}
                availableTransitions={targets}
                disabled={locked}
                rejectionReasonRequired
                buttonClassName="btn btn-ghost btn-sm"
                reasonDialogClassName="modal"
                reasonDialogContentClassName="modal-box w-full max-w-lg space-y-4"
                reasonFormClassName="space-y-4 [&_label]:mb-2 [&_label]:block [&_textarea]:textarea [&_textarea]:textarea-bordered [&_textarea]:w-full [&_button[type=submit]]:btn [&_button[type=submit]]:btn-error"
                focusFallback={() => (retryTrigger.current ?? menuTrigger.current)?.focus()}
                renderDialog={(dialog) =>
                  dialogMounted
                    ? createPortal(<div data-admin-application-id={application.id}>{dialog}</div>, document.body)
                    : dialog
                }
                action={async (payload) => {
                  const to = String(payload.get("to"));
                  const allowed = targets.find((target) => target === to);
                  if (!allowed) throw new Error("This action is unavailable.");
                  await perform(() =>
                    actions.transition(application.id, allowed, String(payload.get("reason") ?? "") || undefined),
                  );
                }}
              />
            </li>
          )}
          {caps?.interviewNote.enabled && (
            <li>
              <button
                ref={noteTrigger}
                type="button"
                disabled={locked}
                onClick={() => {
                  setNoteOpen(true);
                  noteDialog.current?.showModal();
                }}
              >
                Add Note
              </button>
            </li>
          )}
          {!caps && (
            <li>
              <span>Actions unavailable. Refresh to check permissions.</span>
            </li>
          )}
        </ul>
      </div>
      {!noteOpen && feedback}
      <dialog
        ref={noteDialog}
        className="modal"
        aria-labelledby={titleId}
        onClose={() => {
          restoreFocus.current = true;
          setNoteOpen(false);
          noteTrigger.current?.focus();
        }}
        onCancel={(event) => {
          if (state.busy) event.preventDefault();
        }}
      >
        <div className="modal-box">
          <h3 id={titleId} className="font-bold text-lg">
            Add Interview Note
          </h3>
          <fieldset disabled={locked}>
            <ActionForm
              action={async (payload) => {
                if (!caps?.interviewNote.enabled) return { ok: false, error: "This action is unavailable." };
                const note = String(payload.get("note") ?? "").trim();
                if (!note) return { ok: false, error: "Enter a note." };
                return state.execute(() => actions.addInterviewNote(application.id, note));
              }}
              fields={[{ name: "note", type: "textarea", label: "Interview note", required: true }]}
              submitLabel="Save Note"
              onSuccess={closeNote}
            />
          </fieldset>
          {noteOpen && feedback}
          <button type="button" className="btn btn-ghost mt-4" disabled={state.busy} onClick={closeNote}>
            Cancel
          </button>
        </div>
      </dialog>
    </div>
  );
}
