"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { DuesStatus } from "@playaos/api-client";

import { cn } from "../cn";
import { usePlayaOSContext } from "../context";
import { type DuesScope, duesScopeParams, selectDuesRow } from "../dues-scope";
import { useAppearance } from "../hooks/useAppearance";
import { useDuesStatus } from "../hooks/useDuesStatus";

interface CrowdedPaymentWidgetBaseProps {
  /** Profile ID of the member whose payment page to open. */
  readonly memberId: string;
  /** Called when polling detects the member's dues transitioned to paid. */
  readonly onSuccess?: () => void;
  /**
   * Called on:
   * - URL fetch failure (network error or non-Crowded provider)
   * - Popup blocked (button click couldn't open the payment tab)
   * - Polling timeout (5 minutes elapsed without a paid transition)
   */
  readonly onError?: (error: Error) => void;
  /** Extra className applied to the outer card container. */
  readonly className?: string;
}

/** Pass exactly one of `eventId` or `year` (a year with no event); see {@link DuesScope}. */
export type CrowdedPaymentWidgetProps = CrowdedPaymentWidgetBaseProps & DuesScope;

const POLL_INTERVAL_MS = 10_000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

// Mirror DuesStatusBadge: a member is "paid" when amountOwed > 0 AND balance ≤ 0.
// Returning false on no-data / no-dues prevents firing onSuccess for members
// who have nothing owed in the first place.
function isPaid(rows: DuesStatus[] | undefined, scope: DuesScope): boolean {
  // The row for this event (or annual year) only — a sibling event in the same year is not it.
  const latest = selectDuesRow(rows, scope);
  if (!latest) return false;
  const owed = Number(latest.amountOwed ?? 0);
  const balance = Number(latest.balance ?? 0);
  return owed > 0 && balance <= 0;
}

/**
 * Drop-in widget that lets a member pay dues via Crowded.
 *
 * Crowded's checkout is hosted on their domain — no iframe embed library.
 * v1 ships a new-tab redirect: clicking "Pay Dues" calls `globalThis.open(url)`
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
export function CrowdedPaymentWidget({
  memberId,
  onSuccess,
  onError,
  className,
  eventId,
  year,
}: CrowdedPaymentWidgetProps) {
  const { client } = usePlayaOSContext();
  const { elements } = useAppearance();
  // Rebuilt only when the scope's primitives change, so the effects below stay stable.
  const duesScope = useMemo(
    (): DuesScope => (eventId !== undefined ? { eventId, year } : { year: year as number }),
    [eventId, year],
  );
  const dues = useDuesStatus(memberId, duesScopeParams(duesScope));
  const { refetch, data: duesData, status: duesStatus } = dues;

  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<Error | null>(null);
  // Popup-blocked errors are retryable (the user can click again after
  // allowing popups), so they live in a separate state from fetchError —
  // which represents fatal errors that disable the button.
  const [popupError, setPopupError] = useState<Error | null>(null);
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
    setPopupError(null);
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
          const err = new Error(`This widget requires a Crowded payment provider (got "${res.provider}").`);
          setFetchError(err);
          onErrorRef.current?.(err);
          return;
        }
        setPaymentUrl(res.url);
      } catch (e) {
        if (controller.signal.aborted) return;
        const err = e instanceof Error ? e : new Error(String(e));
        setFetchError(err);
        onErrorRef.current?.(err);
      }
    })();
    return () => controller.abort();
  }, [client, memberId]);

  // A new scope is a different dues row: end any polling session started for the old one, so its
  // paid-at-start snapshot is never compared against the new row's status. Reset during render (not
  // in an effect) so the success check below never runs with the old session and the new row.
  // startPayment takes a fresh snapshot before the next session.
  const [pollScope, setPollScope] = useState(duesScope);
  if (pollScope !== duesScope) {
    setPollScope(duesScope);
    setIsPolling(false);
    setTimedOut(false);
  }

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
    if (isPaid(duesData, duesScope) && !wasPaidAtPollStart.current) {
      setIsPolling(false);
      onSuccessRef.current?.();
    }
  }, [isPolling, duesData, duesScope]);

  // The Pay Dues button stays disabled until the initial dues fetch has
  // resolved. Without this, a click during the loading window would leave
  // wasPaidAtPollStart=false even for members who turn out to be already
  // paid, producing a spurious onSuccess on the first poll.
  const duesReady = duesStatus === "success" || duesStatus === "error";

  const startPayment = useCallback(() => {
    if (!paymentUrl || !duesReady) return;
    // Clear any stale popup error from a prior attempt.
    setPopupError(null);
    // Snapshot the paid state at this moment so the polling effect can
    // distinguish "already paid before clicking" from a real transition.
    wasPaidAtPollStart.current = isPaid(duesData, duesScope);
    const opened = globalThis.open(paymentUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      // Popup blocked. Surface a retryable error — leaving the button
      // enabled so the user can click again after allowing popups.
      const err = new Error("Could not open payment page (popup blocked). Please allow popups and retry.");
      setPopupError(err);
      onErrorRef.current?.(err);
      return;
    }
    setTimedOut(false);
    setIsPolling(true);
  }, [paymentUrl, duesReady, duesData, duesScope]);

  const handleRefresh = useCallback(() => {
    setTimedOut(false);
    void refetch();
  }, [refetch]);

  return (
    <div className={cn("playaos-crowded-payment-widget", elements["crowdedPaymentWidget.card"], className)}>
      {fetchError && (
        <p className="text-red-600 text-sm" role="alert">
          Unable to load payment page. Please try again.
        </p>
      )}
      {popupError && !fetchError && (
        <p className="text-red-600 text-sm" role="alert">
          {/* Popup-blocked is the only safe error message to show verbatim
              — it's user-actionable and doesn't leak internal details. */}
          {popupError.message}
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
        disabled={!paymentUrl || !!fetchError || !duesReady || isPolling}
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
