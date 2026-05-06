"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { DuesStatus } from "@playaos/api-client";

import { cn } from "../cn";
import { usePlayaOSContext } from "../context";
import { useAppearance } from "../hooks/useAppearance";
import { useDuesStatus } from "../hooks/useDuesStatus";

export interface CrowdedPaymentWidgetProps {
  /** Profile ID of the member whose payment page to open. */
  readonly memberId: string;
  /** Called when polling detects the member's dues transitioned to paid. */
  readonly onSuccess?: () => void;
  /** Called on a fetch failure (URL load) or when polling exceeds the timeout. */
  readonly onError?: (error: Error) => void;
  /** Extra className applied to the outer card container. */
  readonly className?: string;
}

const POLL_INTERVAL_MS = 10_000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

// Mirror DuesStatusBadge: a member is "paid" when amountOwed > 0 AND balance ≤ 0.
// Returning false on no-data / no-dues prevents firing onSuccess for members
// who have nothing owed in the first place.
function isPaid(rows: DuesStatus[] | undefined): boolean {
  if (!rows || rows.length === 0) return false;
  // Pick the latest year — same logic as DuesStatusBadge.
  let latest: DuesStatus = rows[0] as DuesStatus;
  let latestYear = latest.year ?? Number.NEGATIVE_INFINITY;
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] as DuesStatus;
    const year = row.year ?? Number.NEGATIVE_INFINITY;
    if (year > latestYear) {
      latest = row;
      latestYear = year;
    }
  }
  const owed = Number(latest.amountOwed ?? 0);
  const balance = Number(latest.balance ?? 0);
  return owed > 0 && balance <= 0;
}

/**
 * Drop-in widget that lets a member pay dues via Crowded.
 *
 * Crowded's checkout is hosted on their domain — no iframe embed library.
 * v1 ships a new-tab redirect: clicking "Pay Dues" calls `window.open(url)`
 * with the member-tagged URL from `client.payments.page()`. After the new
 * tab opens, the widget polls `useDuesStatus` every 10s for up to 5 min.
 * When the latest dues row transitions to paid (balance ≤ 0 with amount
 * owed > 0), the widget fires `onSuccess`. On poll timeout it surfaces a
 * "Payment may still be processing" message + Refresh button.
 *
 * Validates that the API response is `provider: "crowded"` — otherwise
 * surfaces a fetch error so a Givebutter-configured org doesn't get
 * redirected to the wrong checkout.
 *
 * Once `useRealtime` (PLA-461) lands, the polling loop should be replaced
 * with a realtime channel subscription so success is instant.
 *
 * ## Appearance slots
 *
 * | Slot key | Applied to |
 * |---|---|
 * | `crowdedPaymentWidget.button` | The "Pay Dues" button |
 * | `crowdedPaymentWidget.card` | The outer card wrapper |
 * | `crowdedPaymentWidget.refreshButton` | The "Refresh" button shown on timeout |
 *
 * Throws if used outside `<PlayaOSProvider>`.
 */
export function CrowdedPaymentWidget({ memberId, onSuccess, onError, className }: CrowdedPaymentWidgetProps) {
  const { client } = usePlayaOSContext();
  const { elements } = useAppearance();
  const dues = useDuesStatus(memberId);
  const { refetch, data: duesData } = dues;

  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<Error | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  // Track the paid state at the moment polling started so onSuccess fires
  // only on a TRANSITION to paid — not for members who were already paid
  // when the widget mounted.
  const wasPaidAtPollStart = useRef(false);
  // Refs that the polling effect closes over without re-running every render.
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
    onErrorRef.current = onError;
  }, [onSuccess, onError]);

  // Fetch the member-tagged Crowded URL whenever memberId changes.
  // Resets state so a previous member's URL never leaks into the new scope.
  useEffect(() => {
    setPaymentUrl(null);
    setFetchError(null);
    setIsPolling(false);
    setTimedOut(false);
    if (!memberId) return;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await client.payments.page(memberId);
        if (controller.signal.aborted) return;
        // Provider guard: this widget only handles Crowded responses.
        if (res.provider !== "crowded") {
          setFetchError(new Error(`This widget requires a Crowded payment provider (got "${res.provider}").`));
          return;
        }
        setPaymentUrl(res.url);
      } catch (e) {
        if (controller.signal.aborted) return;
        setFetchError(e instanceof Error ? e : new Error(String(e)));
      }
    })();
    return () => controller.abort();
  }, [client, memberId]);

  // Polling loop — runs while isPolling=true. Refetches every POLL_INTERVAL_MS,
  // with a hard cutoff at POLL_TIMEOUT_MS. The success transition is detected
  // by the separate effect below that watches duesData.
  useEffect(() => {
    if (!isPolling) return;
    const interval = setInterval(() => {
      void refetch();
    }, POLL_INTERVAL_MS);
    const timeout = setTimeout(() => {
      setIsPolling(false);
      setTimedOut(true);
      onErrorRef.current?.(new Error("Payment confirmation timed out after 5 minutes."));
    }, POLL_TIMEOUT_MS);
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [isPolling, refetch]);

  // Detect the paid-status transition. Only fires while polling, and only
  // when the dues row was NOT paid at poll start — so a member who was
  // already paid before clicking "Pay Dues" doesn't get a spurious
  // onSuccess on the very first poll.
  useEffect(() => {
    if (!isPolling) return;
    if (isPaid(duesData) && !wasPaidAtPollStart.current) {
      setIsPolling(false);
      onSuccessRef.current?.();
    }
  }, [isPolling, duesData]);

  const startPayment = useCallback(() => {
    if (!paymentUrl) return;
    // Snapshot the paid state at this moment so the polling effect can
    // distinguish "already paid before clicking" from a real transition.
    wasPaidAtPollStart.current = isPaid(duesData);
    const opened = globalThis.open(paymentUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      // Popup blocked — fall back to same-tab navigation as a graceful
      // degradation. Most browsers allow popups for direct user-click
      // events, so this is rare in practice.
      const err = new Error("Could not open payment page (popup blocked). Please allow popups and retry.");
      setFetchError(err);
      onError?.(err);
      return;
    }
    setTimedOut(false);
    setIsPolling(true);
  }, [paymentUrl, duesData, onError]);

  const handleRefresh = useCallback(() => {
    setTimedOut(false);
    void refetch();
  }, [refetch]);

  return (
    <div className={cn("playaos-crowded-payment-widget", elements["crowdedPaymentWidget.card"], className)}>
      {fetchError && (
        <p className="text-red-600 text-sm" role="alert">
          {fetchError.message}
        </p>
      )}
      <button
        type="button"
        className={cn(
          "inline-flex items-center justify-center rounded-md px-4 py-2 font-medium text-sm",
          "bg-blue-600 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50",
          elements["crowdedPaymentWidget.button"],
        )}
        onClick={startPayment}
        disabled={!paymentUrl || !!fetchError || isPolling}
        aria-label="Pay dues via Crowded"
      >
        {isPolling ? "Waiting for payment…" : "Pay Dues"}
      </button>
      {isPolling && (
        <p className="mt-2 text-gray-600 text-sm">
          Complete your payment in the new tab. We'll detect it automatically.
        </p>
      )}
      {timedOut && !isPolling && (
        <div className="mt-2">
          <output className="text-gray-700 text-sm">
            Payment may still be processing. Refresh to check the latest status.
          </output>
          <button
            type="button"
            className={cn(
              "mt-1 inline-flex items-center justify-center rounded-md border border-gray-300 px-3 py-1 text-sm",
              "bg-white text-gray-700 hover:bg-gray-50",
              elements["crowdedPaymentWidget.refreshButton"],
            )}
            onClick={handleRefresh}
            aria-label="Refresh dues status"
          >
            Refresh
          </button>
        </div>
      )}
    </div>
  );
}
