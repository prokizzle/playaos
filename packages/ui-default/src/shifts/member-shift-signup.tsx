"use client";

import { useId } from "react";

import { type MemberShiftSignupOptions, useMemberShiftSignup } from "@playaos/ui";

import { cn } from "../lib/cn.js";

export interface MemberShiftSignupCopy {
  signup: string;
  waitlist: string;
  full: string;
  unavailable: string;
  cancel: string;
  waitlisted: string;
  signedUp: string;
  saving: string;
  refreshing: string;
  retryRead: string;
  signupReceived: string;
  waitlistReceived: string;
  cancelReceived: string;
  updated: string;
  readError: string;
  saveError: string;
  reconciliationError: string;
}
export interface MemberShiftSignupProps extends MemberShiftSignupOptions {
  copy?: Partial<MemberShiftSignupCopy>;
  className?: string;
}
const DEFAULT_COPY: MemberShiftSignupCopy = {
  signup: "Sign Up",
  waitlist: "Join Waitlist",
  full: "Shift Full",
  unavailable: "Signup unavailable",
  cancel: "Cancel signup",
  waitlisted: "Waitlisted",
  signedUp: "Signed up",
  saving: "Saving…",
  refreshing: "Refreshing signup status…",
  retryRead: "Retry loading signup status",
  signupReceived: "Signup request received.",
  waitlistReceived: "Waitlist request received.",
  cancelReceived: "Cancellation received.",
  updated: "Signup status refreshed.",
  readError: "Your request was saved, but the current signup status could not be loaded. Please retry loading status.",
  saveError: "Your request could not be saved. Please try again.",
  reconciliationError:
    "The current signup status could not be loaded. Retry loading status before making another request.",
};

/** Displays the host's current membership and availability, not a local capacity model. */
export function MemberShiftSignup({ copy: overrides, className, ...options }: MemberShiftSignupProps) {
  const control = useMemberShiftSignup(options);
  const copy = { ...DEFAULT_COPY, ...overrides };
  const reasonId = useId();
  const { signup, availability } = control.state;
  const eligible = availability.canSignup && (!availability.isFull || availability.canWaitlist);
  const actionLabel = signup
    ? copy.cancel
    : !availability.canSignup
      ? copy.unavailable
      : availability.isFull
        ? availability.canWaitlist
          ? copy.waitlist
          : copy.full
        : copy.signup;
  const receiptLabel =
    control.receipt?.kind === "cancel"
      ? copy.cancelReceived
      : control.receipt?.waitlisted
        ? copy.waitlistReceived
        : copy.signupReceived;
  return (
    <div className={cn("space-y-2", className)} aria-busy={control.busy}>
      {signup && (
        <p className={cn("badge", signup.status === "waitlisted" ? "badge-warning" : "badge-success")}>
          {signup.status === "waitlisted" ? copy.waitlisted : copy.signedUp}
        </p>
      )}
      {availability.reason && (
        <p id={reasonId} className="text-base-content/60 text-sm">
          {availability.reason}
        </p>
      )}
      {control.error && (
        <p role="alert" className="text-error text-sm">
          {control.error.kind === "read"
            ? copy.readError
            : control.error.cause instanceof Error
              ? control.error.cause.message
              : copy.saveError}
        </p>
      )}
      {control.readFailed && !control.receipt && (
        <p role="status" className="text-error text-sm">
          {copy.reconciliationError}
        </p>
      )}
      {(control.receipt || control.updated) && (
        <p role="status" className="text-sm">
          {control.receipt ? (
            <>
              {receiptLabel} {control.reading && copy.refreshing}
            </>
          ) : (
            copy.updated
          )}
        </p>
      )}
      <button
        type="button"
        className={cn("btn btn-sm", signup ? "btn-outline" : "btn-primary")}
        aria-describedby={availability.reason ? reasonId : undefined}
        disabled={control.busy || control.needsRead || (signup ? !availability.canCancel : !eligible)}
        onClick={() => {
          if (signup) void control.cancel();
          else void control.signup();
        }}
      >
        {control.writing ? copy.saving : actionLabel}
      </button>
      {control.needsRead && (
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={control.busy}
          onClick={() => void control.retryRead()}
        >
          {copy.retryRead}
        </button>
      )}
    </div>
  );
}
