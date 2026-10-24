"use client";

import { useLayoutEffect, useRef, useState } from "react";

import type { ShiftSignup } from "@playaos/api-client";

export interface MemberShiftSignupState {
  shiftId: string;
  /** The acting member's current signup; historical cancellations are supplied as null. */
  signup: Pick<ShiftSignup, "id" | "status"> | null;
  availability: {
    canSignup: boolean;
    canCancel: boolean;
    isFull: boolean;
    canWaitlist: boolean;
    reason?: string;
  };
}
export interface MemberShiftSignupActions {
  signup: (shiftId: string) => Promise<{ signupId: string; waitlisted: boolean }>;
  cancel: (signupId: string) => Promise<void>;
}
export interface MemberShiftSignupOptions {
  state: MemberShiftSignupState;
  subjectKey: string;
  actions: MemberShiftSignupActions;
  loadState: () => Promise<MemberShiftSignupState>;
  onRefresh?: () => void;
  onError?: (cause: unknown) => void;
}
export type MemberShiftSignupReceipt =
  | { kind: "signup"; signupId: string; waitlisted: boolean }
  | { kind: "cancel"; signupId: string };
interface SignupError {
  kind: "write" | "read";
  cause: unknown;
}

function settlesReceipt(state: MemberShiftSignupState, receipt: MemberShiftSignupReceipt) {
  return receipt.kind === "signup" ? state.signup?.id === receipt.signupId : state.signup?.id !== receipt.signupId;
}

/** Coordinates acknowledged writes and canonical reads; supplied API flags own eligibility. */
export function useMemberShiftSignup(options: MemberShiftSignupOptions) {
  const { state, subjectKey } = options;
  const [current, setCurrent] = useState(state);
  const [phase, setPhase] = useState<"idle" | "writing" | "reading">("idle");
  const [error, setError] = useState<SignupError | null>(null);
  const [receipt, setReceipt] = useState<MemberShiftSignupReceipt | null>(null);
  const [updated, setUpdated] = useState(false);
  const [needsRead, setNeedsRead] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const reconciliation = useRef(false);
  const latest = useRef(options);
  const canonical = useRef(state);
  const owner = useRef({ subjectKey, shiftId: state.shiftId });
  const mounted = useRef(true);
  const writing = useRef(false);
  const generation = useRef(0);
  const reading = useRef<number | null>(null);
  const acknowledgement = useRef<MemberShiftSignupReceipt | null>(null);

  useLayoutEffect(() => {
    latest.current = options;
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  useLayoutEffect(() => {
    const changedOwner = owner.current.subjectKey !== subjectKey || owner.current.shiftId !== state.shiftId;
    if (changedOwner) owner.current = { subjectKey, shiftId: state.shiftId };
    generation.current++;
    reading.current = null;
    canonical.current = state;
    setCurrent(state);
    setUpdated(false);
    setReadFailed(false);
    if (changedOwner || (acknowledgement.current && settlesReceipt(state, acknowledgement.current))) {
      reconciliation.current = false;
      setNeedsRead(false);
    }
    setPhase(writing.current ? "writing" : "idle");
    setError((previous) => (changedOwner || previous?.kind !== "write" ? null : previous));
    if (changedOwner || (acknowledgement.current && settlesReceipt(state, acknowledgement.current))) {
      acknowledgement.current = null;
      setReceipt(null);
    }
    // An unrelated same-owner snapshot may predate an acknowledged write. Keep its
    // receipt/read-only retry until a fresh read (or matching host snapshot) settles it.
    // Failed writes have no receipt to match; same-owner props cannot unlock their read retry.
  }, [state, subjectKey]);

  async function reload() {
    const readOwner = owner.current;
    const request = ++generation.current;
    reading.current = request;
    setPhase("reading");
    setReadFailed(false);
    setError((previous) => (previous?.kind === "write" ? previous : null));
    let refreshed = false;
    try {
      const next = await latest.current.loadState();
      if (!mounted.current || owner.current !== readOwner || request !== generation.current) return;
      if (next.shiftId !== readOwner.shiftId) throw new Error("Signup status belongs to a different shift.");
      canonical.current = next;
      setCurrent(next);
      acknowledgement.current = null;
      reconciliation.current = false;
      setNeedsRead(false);
      setReceipt(null);
      setUpdated(true);
      refreshed = true;
    } catch (cause) {
      if (mounted.current && owner.current === readOwner && request === generation.current) {
        setReadFailed(true);
        setError((previous) => (previous?.kind === "write" ? previous : { kind: "read", cause }));
        latest.current.onError?.(cause);
      }
    } finally {
      if (mounted.current && owner.current === readOwner && request === generation.current) {
        reading.current = null;
        setPhase(writing.current ? "writing" : "idle");
      }
    }
    if (refreshed) latest.current.onRefresh?.();
  }

  async function mutate(kind: "signup" | "cancel") {
    if (writing.current || reading.current !== null || reconciliation.current) return;
    const snapshot = canonical.current;
    if (kind === "signup") {
      const { canSignup, isFull, canWaitlist } = snapshot.availability;
      if (snapshot.signup || !canSignup || (isFull && !canWaitlist)) return;
    } else if (!snapshot.signup || !snapshot.availability.canCancel) return;
    const writeOwner = owner.current;
    const signupId = snapshot.signup?.id;
    const actions = latest.current.actions;
    writing.current = true;
    generation.current++;
    setPhase("writing");
    setError(null);
    setUpdated(false);
    let saved: MemberShiftSignupReceipt;
    try {
      if (kind === "signup") {
        const result = await actions.signup(snapshot.shiftId);
        saved = { kind, ...result };
      } else {
        // The owned id was captured before awaiting, never inferred from an acknowledgement.
        if (!signupId) return;
        await actions.cancel(signupId);
        saved = { kind, signupId };
      }
    } catch (cause) {
      if (mounted.current && owner.current === writeOwner) {
        reconciliation.current = true;
        setNeedsRead(true);
        setError({ kind: "write", cause });
        latest.current.onError?.(cause);
      }
      return;
    } finally {
      writing.current = false;
      if (mounted.current) setPhase(reading.current === null ? "idle" : "reading");
    }
    if (!mounted.current || owner.current !== writeOwner) return;
    reconciliation.current = true;
    setNeedsRead(true);
    acknowledgement.current = saved;
    setReceipt(saved);
    // A host snapshot during the write invalidates old reads, not the successful
    // same-owner acknowledgement. Reconcile using the latest host read callback.
    await reload();
  }

  async function retryRead() {
    if (writing.current || reading.current !== null || !reconciliation.current) return;
    await reload();
  }

  return {
    state: current,
    receipt,
    error,
    updated,
    needsRead,
    readFailed,
    busy: phase !== "idle",
    writing: phase === "writing",
    reading: phase === "reading",
    signup: () => mutate("signup"),
    cancel: () => mutate("cancel"),
    retryRead,
  };
}
