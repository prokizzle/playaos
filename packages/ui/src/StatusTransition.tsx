"use client";

import {
  type ReactNode,
  startTransition,
  useEffect,
  useId,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
} from "react";

import { ActionForm, type ActionFormResult } from "./ActionForm";
import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";

export type TransitionStatus = "invite_sent" | "interviewed" | "approved" | "waitlisted" | "rejected";
export interface StatusTransitionProps {
  applicationId: string;
  currentStatus: string;
  availableTransitions: TransitionStatus[];
  action: (payload: FormData) => void | Promise<void>;
  rejectionReasonRequired?: boolean;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  reasonDialogClassName?: string;
  reasonDialogContentClassName?: string;
  reasonFormClassName?: string;
  focusFallback?: () => void;
  renderDialog?: (dialog: ReactNode) => ReactNode;
  onTransition?: (status: TransitionStatus) => void;
  onError?: (reason: string) => void;
}
const LABELS: Record<TransitionStatus, string> = {
  invite_sent: "Invite to Interview",
  interviewed: "Mark Interview Complete",
  approved: "Approve",
  waitlisted: "Waitlist",
  rejected: "Reject",
};
export function StatusTransition(props: StatusTransitionProps) {
  return <TransitionControls key={props.applicationId} {...props} />;
}
const VARIANTS = {
  invite_sent: "primary",
  interviewed: "primary",
  approved: "success",
  waitlisted: "warning",
  rejected: "error",
} as const;
function TransitionControls({
  applicationId,
  currentStatus,
  availableTransitions,
  action,
  rejectionReasonRequired = false,
  disabled = false,
  className,
  buttonClassName,
  reasonDialogClassName,
  reasonDialogContentClassName,
  reasonFormClassName,
  focusFallback,
  renderDialog = (dialog) => dialog,
  onTransition,
  onError,
}: StatusTransitionProps) {
  const id = useId();
  const confirm = useRef<HTMLDialogElement>(null);
  const reasonDialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const mounted = useRef(true);
  const restoreFocus = useRef(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const writing = useRef(false);
  const [pending, setPending] = useOptimistic(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (!restoreFocus.current || reasonOpen || pending || (disabled && !focusFallback)) return;
    const target = trigger.current;
    if (target?.isConnected && !target.disabled) target.focus();
    if (!target || document.activeElement !== target) focusFallback?.();
    restoreFocus.current = false;
  }, [reasonOpen, pending, disabled, focusFallback]);
  function closeReason() {
    restoreFocus.current = true;
    reasonDialog.current?.close();
    setReasonOpen(false);
  }
  async function execute(status: TransitionStatus, payload = new FormData()): Promise<ActionFormResult> {
    if (writing.current || disabled) return { ok: false, error: "Another application action is pending." };
    if (status === "rejected" && rejectionReasonRequired && !String(payload.get("reason") ?? "").trim())
      return {
        ok: false,
        error: "A rejection reason is required.",
        fieldErrors: { reason: "Enter a rejection reason." },
      };
    writing.current = true;
    setPending(true);
    setError(null);
    payload.set("id", applicationId);
    payload.set("to", status);
    payload.set("currentStatus", currentStatus);
    try {
      await action(payload);
      if (mounted.current) onTransition?.(status);
      return { ok: true };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Application action failed";
      if (mounted.current) {
        if (!(status === "rejected" && rejectionReasonRequired)) setError(message);
        onError?.(message);
      }
      return { ok: false, error: message };
    } finally {
      writing.current = false;
    }
  }
  return (
    <div className={className} aria-busy={pending}>
      {availableTransitions.map((status) => (
        <Button
          key={status}
          className={buttonClassName}
          variant={VARIANTS[status]}
          size="sm"
          disabled={disabled || pending}
          onClick={(event) => {
            if (writing.current || disabled) return;
            if (status === "rejected") {
              trigger.current = event.currentTarget;
              if (rejectionReasonRequired) {
                setReasonOpen(true);
                reasonDialog.current?.showModal();
              } else confirm.current?.showModal();
            } else
              startTransition(async () => {
                await execute(status);
              });
          }}
        >
          {pending ? "…" : LABELS[status]}
        </Button>
      ))}
      {error && <p role="alert">{error}</p>}
      {availableTransitions.includes("rejected") &&
        (rejectionReasonRequired ? (
          renderDialog(
            <dialog
              ref={reasonDialog}
              className={reasonDialogClassName}
              aria-labelledby={`${id}-reason-title`}
              onCancel={(event) => {
                if (writing.current) event.preventDefault();
              }}
              onClose={() => {
                restoreFocus.current = true;
                setReasonOpen(false);
              }}
            >
              <div className={reasonDialogContentClassName}>
                <h2 id={`${id}-reason-title`}>Reject this application?</h2>
                <fieldset disabled={disabled || pending}>
                  <ActionForm
                    className={reasonFormClassName}
                    action={(payload) => execute("rejected", payload)}
                    fields={[{ name: "reason", type: "textarea", label: "Rejection reason", required: true }]}
                    submitLabel="Reject application"
                    onSuccess={() => {
                      if (mounted.current) {
                        closeReason();
                      }
                    }}
                  />
                </fieldset>
                <Button
                  disabled={pending}
                  className={buttonClassName}
                  onClick={() => {
                    if (!writing.current) closeReason();
                  }}
                >
                  Cancel
                </Button>
              </div>
            </dialog>,
          )
        ) : (
          <ConfirmDialog
            ref={confirm}
            id={id}
            message="Reject this application?"
            onConfirm={() =>
              startTransition(async () => {
                await execute("rejected");
              })
            }
          />
        ))}
    </div>
  );
}
