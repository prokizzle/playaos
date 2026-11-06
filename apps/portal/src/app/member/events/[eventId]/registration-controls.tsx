"use client";

import { type ReactNode, startTransition, useActionState } from "react";

import type { EventParticipationStatus, RegistrationOutcome } from "@playa-os/portal-data/members/event-registration";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Badge, Button } from "@playaos/ui-kit";

import { PARTICIPATION_STATUS_LABELS } from "@/lib/event-format";

type RegistrationChange = Result<{ status: EventParticipationStatus; changed: boolean }>;

export interface RegistrationControlsActions {
  register: (eventId: string) => Promise<RegistrationChange>;
  cancel: (eventId: string) => Promise<RegistrationChange>;
}

interface RegistrationControlsProps {
  eventId: string;
  participationStatus: EventParticipationStatus | null;
  /** What registering now would do under the event's rules. */
  outcome: RegistrationOutcome;
  actions: RegistrationControlsActions;
}

interface FeedbackState {
  message: string | null;
  error: string | null;
}

const IDLE: FeedbackState = { message: null, error: null };

const ACTIVE = new Set<EventParticipationStatus>(["pending", "confirmed", "waitlisted"]);

const REGISTER_LABELS: Partial<Record<RegistrationOutcome, string>> = {
  confirm: "Register",
  waitlist: "Join the waitlist",
  request: "Request to join",
};

const UNAVAILABLE_COPY: Partial<Record<RegistrationOutcome, string>> = {
  invite_only: "This event is invite-only. Ask an organizer for an invitation.",
  not_yet_open: "Registration has not opened yet.",
  closed: "Registration has closed.",
  archived: "This event is archived. Registration is read-only.",
};

function resultMessage(result: RegistrationChange, verb: "register" | "cancel"): FeedbackState {
  if (!result.success) return { message: null, error: result.error };
  if (!result.data.changed) {
    return { message: verb === "register" ? "You are already registered." : "Already cancelled.", error: null };
  }
  const label = PARTICIPATION_STATUS_LABELS[result.data.status]?.label ?? result.data.status;
  return { message: `Saved. Your status: ${label}.`, error: null };
}

/**
 * Register, cancel and re-register for one event. The button is disabled while a request is in
 * flight, so a double click sends one request; the server treats a repeat as a no-op anyway.
 */
export function RegistrationControls({ eventId, participationStatus, outcome, actions }: RegistrationControlsProps) {
  const [state, submit, isPending] = useActionState<FeedbackState, "register" | "cancel">(async (_previous, verb) => {
    try {
      const result = verb === "register" ? await actions.register(eventId) : await actions.cancel(eventId);
      return resultMessage(result, verb);
    } catch {
      return { message: null, error: "Could not save your registration. Please try again." };
    }
  }, IDLE);

  const status = participationStatus ? PARTICIPATION_STATUS_LABELS[participationStatus] : undefined;
  const isActive = participationStatus !== null && ACTIVE.has(participationStatus);
  const canRegister = outcome !== "archived" && (participationStatus === null || participationStatus === "cancelled");
  const registerLabel = REGISTER_LABELS[outcome];

  let control: ReactNode = null;
  if (outcome === "archived") {
    control = <p className="text-base-content/70 text-sm">{UNAVAILABLE_COPY.archived}</p>;
  } else if (isActive) {
    control = (
      <Button
        type="button"
        variant="outline"
        loading={isPending}
        loadingLabel="Cancelling…"
        disabled={isPending}
        onClick={() => startTransition(() => submit("cancel"))}
      >
        Cancel registration
      </Button>
    );
  } else if (participationStatus === "declined") {
    control = (
      <p className="text-base-content/70 text-sm">
        An organizer declined this registration. Contact the organizers to rejoin.
      </p>
    );
  } else if (participationStatus === "legacy_unknown") {
    control = (
      <p className="text-base-content/70 text-sm">Contact the organizers to change this imported registration.</p>
    );
  } else if (canRegister && registerLabel) {
    control = (
      <Button
        type="button"
        variant="primary"
        loading={isPending}
        loadingLabel="Saving…"
        disabled={isPending}
        onClick={() => startTransition(() => submit("register"))}
      >
        {participationStatus === "cancelled" ? `${registerLabel} again` : registerLabel}
      </Button>
    );
  } else {
    control = <p className="text-base-content/70 text-sm">{UNAVAILABLE_COPY[outcome]}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-base-content/70 text-sm">Your registration:</span>
        {status ? <Badge tone={status.tone}>{status.label}</Badge> : <Badge tone="ghost">Not registered</Badge>}
      </div>
      {control}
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
