"use client";

import { useLayoutEffect, useRef, useState } from "react";

import type { PaymentPageResponse } from "@playaos/api-client";

export interface MemberPaymentActions {
  getCheckout: () => Promise<PaymentPageResponse>;
  openCheckout?: (checkout: PaymentPageResponse) => Promise<"opened" | "canceled"> | "opened" | "canceled";
  confirmPayment?: () => Promise<"confirmed" | "pending">;
}
export interface MemberPaymentOptions {
  actions: MemberPaymentActions;
  ownerKey?: string;
  disabled?: boolean;
  unavailableReason?: string;
}

/** Validate the host response before passing it to any browser or injected launcher. */
export function validateMemberPaymentCheckout(checkout: PaymentPageResponse): PaymentPageResponse {
  if (!/^https?:\/\//i.test(checkout.url)) throw new Error("Payment checkout URL is unavailable.");
  const url = new URL(checkout.url);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
    throw new Error("Payment checkout URL is unavailable.");
  }
  return { ...checkout, url: url.href };
}

/** The external page owns payment; this launcher never acknowledges a payment. */
export function openMemberPaymentCheckout(checkout: PaymentPageResponse): "opened" {
  const safe = validateMemberPaymentCheckout(checkout);
  const popup = safe.provider === "givebutter" && safe.modalSupported;
  const handle = window.open("about:blank", "_blank", popup ? "popup,width=600,height=800" : undefined);
  if (!handle) {
    window.location.assign(safe.url);
    return "opened";
  }
  try {
    // Retain the handle for navigation while severing reverse access before the
    // external page loads. The no-opener feature itself can hide the handle.
    handle.opener = null;
    handle.location.replace(safe.url);
  } catch (cause) {
    handle.close();
    throw cause;
  }
  return "opened";
}

export function useMemberPayment(options: MemberPaymentOptions) {
  const [phase, setPhase] = useState<"idle" | "launching" | "checking">("idle");
  const [status, setStatus] = useState<"idle" | "pending" | "confirmed">("idle");
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(options);
  const owner = useRef({ key: options.ownerKey });
  const mounted = useRef(true);
  const active = useRef<object | null>(null);
  const confirmed = useRef(false);
  const closeReserved = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    latest.current = options;
    if (owner.current.key !== options.ownerKey) {
      closeReserved.current?.();
      closeReserved.current = null;
      owner.current = { key: options.ownerKey };
      active.current = null;
      confirmed.current = false;
      setPhase("idle");
      setStatus("idle");
      setError(null);
    }
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      closeReserved.current?.();
      closeReserved.current = null;
      mounted.current = false;
      active.current = null;
    };
  }, []);

  async function run(kind: "launch" | "check") {
    if (
      confirmed.current ||
      active.current ||
      latest.current.disabled ||
      latest.current.unavailableReason ||
      (kind === "check" && !latest.current.actions.confirmPayment)
    )
      return;
    const request = {};
    const requestOwner = owner.current;
    const actions = latest.current.actions;
    const current = () => mounted.current && owner.current === requestOwner && active.current === request;
    active.current = request;
    setError(null);
    setPhase(kind === "launch" ? "launching" : "checking");
    let reserved: Window | null = null;
    let reservationPending = false;
    const closeReservation = () => {
      if (reservationPending) {
        reservationPending = false;
        reserved?.close();
      }
    };
    try {
      if (kind === "launch" && !actions.openCheckout) {
        // Preserve the click's user activation before requesting server metadata.
        // The provider is unknown, so reserve a normal tab rather than a popup.
        reserved = window.open("about:blank", "_blank");
        reservationPending = true;
        closeReserved.current = closeReservation;
        if (reserved) reserved.opener = null;
      }
      if (kind === "check") {
        const result = await actions.confirmPayment?.();
        if (current()) {
          confirmed.current = result === "confirmed";
          setStatus(confirmed.current ? "confirmed" : "pending");
        }
      } else {
        const checkout = validateMemberPaymentCheckout(await actions.getCheckout());
        if (!current() || latest.current.disabled || latest.current.unavailableReason) return;
        let result: "opened" | "canceled";
        if (actions.openCheckout) {
          result = await actions.openCheckout(checkout);
        } else if (reserved?.closed) {
          result = "canceled";
        } else {
          if (reserved) reserved.location.replace(checkout.url);
          else window.location.assign(checkout.url);
          reservationPending = false;
          result = "opened";
        }
        if (current()) setStatus(result === "canceled" ? "idle" : "pending");
      }
    } catch (cause) {
      if (current()) setError(cause);
    } finally {
      closeReservation();
      if (closeReserved.current === closeReservation) closeReserved.current = null;
      if (current()) {
        active.current = null;
        setPhase("idle");
      }
    }
  }
  return { phase, status, error, busy: phase !== "idle", launch: () => run("launch"), checkStatus: () => run("check") };
}
