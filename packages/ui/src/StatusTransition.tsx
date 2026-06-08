"use client";

import { ActionButton } from "./ActionButton";
import { Button } from "./Button";

export type TransitionStatus = "invite_sent" | "approved" | "waitlisted" | "rejected";

export interface StatusTransitionProps {
  applicationId: string;
  currentStatus: string;
  availableTransitions: TransitionStatus[];
  action: (payload: FormData) => void | Promise<void>;
  rejectionReasonRequired?: boolean;
  /** Called after any successful transition */
  onTransition?: (status: TransitionStatus) => void;
  /** Called on transition error */
  onError?: (reason: string) => void;
}

const STATUS_LABELS: Record<TransitionStatus, string> = {
  invite_sent: "Invite to Interview",
  approved: "Approve",
  waitlisted: "Waitlist",
  rejected: "Reject",
};

const STATUS_VARIANTS: Record<TransitionStatus, "primary" | "warning" | "error"> = {
  invite_sent: "primary",
  approved: "primary",
  waitlisted: "warning",
  rejected: "error",
};

const DESTRUCTIVE_TRANSITIONS: TransitionStatus[] = ["rejected"];

/**
 * Application status transition buttons.
 *
 * Renders an ActionButton per available transition. Destructive transitions
 * (rejected) require confirmation. Wraps ActionButton internally.
 */
export function StatusTransition({
  applicationId,
  currentStatus,
  availableTransitions,
  action,
  onTransition,
  onError,
}: StatusTransitionProps) {
  return (
    <>
      {availableTransitions.map((status) => {
        const isDestructive = DESTRUCTIVE_TRANSITIONS.includes(status);

        return (
          <ActionButton
            key={status}
            action={action}
            params={{ id: applicationId, to: status, currentStatus }}
            confirm={isDestructive ? `Reject this application?` : undefined}
            variant={STATUS_VARIANTS[status]}
            size="sm"
            onSuccess={() => onTransition?.(status)}
            onError={onError}
          >
            {({ pending }) => (pending ? "…" : STATUS_LABELS[status])}
          </ActionButton>
        );
      })}
    </>
  );
}
