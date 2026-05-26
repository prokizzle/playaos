"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "../cn";
import { usePlayaOSContext } from "../context";
import { useAppearance } from "../hooks/useAppearance";
import { useDuesStatus } from "../hooks/useDuesStatus";

export interface GivebutterPaymentWidgetProps {
  /** Profile ID of the member whose payment page to open. */
  readonly memberId: string;
  /** Called when Givebutter signals a successful payment. */
  readonly onSuccess?: () => void;
  /** Called when Givebutter signals a payment error. */
  readonly onError?: (error: Error) => void;
  /** Extra className applied to the outer card container. */
  readonly className?: string;
}

const GIVEBUTTER_ALLOWED_ORIGINS = new Set([
  "https://givebutter.com",
  "https://www.givebutter.com",
  "https://sandbox.givebutter.com",
]);

function getAllowedGivebutterUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (!GIVEBUTTER_ALLOWED_ORIGINS.has(url.origin)) return null;
    return url;
  } catch {
    return null;
  }
}

// Givebutter posts this message type from their hosted page on success.
// The actual event structure is undocumented but follows the pattern:
// { type: "givebutter:donation:success" } or similar. We match broadly,
// but only AFTER origin/source validation in the listener.
function isGivebutterSuccess(event: MessageEvent): boolean {
  if (typeof event.data !== "object" || !event.data) return false;
  const type: unknown = event.data.type;
  return typeof type === "string" && type.toLowerCase().includes("success");
}

function isGivebutterError(event: MessageEvent): boolean {
  if (typeof event.data !== "object" || !event.data) return false;
  const type: unknown = event.data.type;
  return typeof type === "string" && type.toLowerCase().includes("error");
}

/**
 * Drop-in widget that lets a member pay dues via Givebutter without leaving
 * the camp's embedded site.
 *
 * Calls `client.payments.page(memberId)` on mount to fetch the
 * member-tagged Givebutter URL. Renders a "Pay Dues" button; clicking it
 * opens a modal dialog with the Givebutter hosted page embedded in an
 * iframe. On payment success the modal closes, `useDuesStatus` is
 * invalidated, and `onSuccess` fires.
 *
 * Validates that the API response is `provider: "givebutter"` with
 * `modalSupported: true` — otherwise surfaces a fetch error so a
 * mis-configured org (e.g. set to Crowded) can't render the wrong
 * checkout in the modal.
 *
 * ## Appearance slots
 *
 * | Slot key | Applied to |
 * |---|---|
 * | `givebutterPaymentWidget.button` | The "Pay Dues" button |
 * | `givebutterPaymentWidget.card` | The outer card wrapper |
 *
 * Throws if used outside `<PlayaOSProvider>`.
 */
export function GivebutterPaymentWidget({ memberId, onSuccess, onError, className }: GivebutterPaymentWidgetProps) {
  const { client } = usePlayaOSContext();
  const { elements } = useAppearance();
  const { refetch } = useDuesStatus(memberId);

  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<Error | null>(null);
  const [paymentError, setPaymentError] = useState<Error | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Origin allowlist for postMessage validation. The URL was validated before
  // assignment, and this repeats the same fixed allowlist check so message
  // trust never comes from the API response alone.
  const expectedOrigin = useMemo(() => {
    if (!paymentUrl) return null;
    return getAllowedGivebutterUrl(paymentUrl)?.origin ?? null;
  }, [paymentUrl]);

  // Fetch the member-tagged Givebutter URL whenever memberId changes.
  // Resets state so a previous member's URL never leaks into the new scope,
  // and closes the dialog if it was open against the previous member.
  useEffect(() => {
    setPaymentUrl(null);
    setFetchError(null);
    setPaymentError(null);
    // If the modal was open against the previous member, close it — leaving
    // it open with no URL would render an empty body.
    dialogRef.current?.close();
    if (!memberId) return;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await client.payments.page(memberId);
        if (controller.signal.aborted) return;
        // Provider-specific guard: if the org is configured with a different
        // provider, or the response says modal isn't supported, surface an
        // error. The consumer can swap to <CrowdedPaymentWidget> or fall back
        // to a redirect flow.
        if (res.provider !== "givebutter" || !res.modalSupported) {
          setFetchError(
            new Error(
              `Payment provider does not support embedded modal checkout (got provider="${res.provider}", modalSupported=${res.modalSupported}).`,
            ),
          );
          return;
        }
        const allowedUrl = getAllowedGivebutterUrl(res.url);
        if (!allowedUrl) {
          setFetchError(new Error("Payment provider returned an unsupported Givebutter checkout URL."));
          return;
        }
        setPaymentUrl(allowedUrl.toString());
      } catch (e) {
        if (controller.signal.aborted) return;
        setFetchError(e instanceof Error ? e : new Error(String(e)));
      }
    })();
    return () => controller.abort();
  }, [client, memberId]);

  // Listen for postMessage events from the Givebutter iframe.
  // Validates origin AND source window — without this, any script on the
  // host page (or any other iframe) could spoof a "success" message.
  useEffect(() => {
    if (!isOpen || !expectedOrigin) return;
    function handleMessage(event: MessageEvent) {
      // Origin must match the payment iframe's origin exactly.
      if (event.origin !== expectedOrigin) return;
      // Source must be the payment iframe's contentWindow — blocks same-origin
      // sibling iframes from spoofing.
      if (event.source !== iframeRef.current?.contentWindow) return;

      if (isGivebutterSuccess(event)) {
        // close() triggers the native "close" event → onDialogClose → setIsOpen(false)
        dialogRef.current?.close();
        void refetch();
        onSuccess?.();
      } else if (isGivebutterError(event)) {
        const err = new Error("Givebutter payment error");
        setPaymentError(err);
        onError?.(err);
      }
    }
    globalThis.addEventListener("message", handleMessage);
    return () => globalThis.removeEventListener("message", handleMessage);
  }, [isOpen, expectedOrigin, refetch, onSuccess, onError]);

  const openModal = useCallback(() => {
    const dialog = dialogRef.current;
    if (!paymentUrl || !dialog) return;
    // Clear any stale payment error from a prior attempt so the modal
    // reopens fresh. (paymentError is informational; unlike fetchError it
    // does NOT disable the button — failed payments should be retryable.)
    setPaymentError(null);
    try {
      // Bare call (no optional chaining) — if showModal is missing on this
      // browser (no <dialog> support), this throws and we hit the catch.
      // Optional chaining would silently no-op and leave isOpen=true.
      dialog.showModal();
      setIsOpen(true);
    } catch {
      // showModal() can throw if the dialog isn't in the DOM, is already
      // open, or the browser doesn't support <dialog>. Leave isOpen=false
      // so the postMessage listener doesn't attach to a non-visible modal.
    }
  }, [paymentUrl]);

  // Called by the close button — triggers native close → onDialogClose.
  const requestClose = useCallback(() => dialogRef.current?.close(), []);

  // Called by the dialog's native onClose event (Escape key or close() call).
  // Restores keyboard focus to the trigger button so screen-reader / keyboard
  // users land back where they started.
  const onDialogClose = useCallback(() => {
    setIsOpen(false);
    triggerRef.current?.focus();
  }, []);

  return (
    <div className={cn("playaos-givebutter-payment-widget", elements["givebutterPaymentWidget.card"], className)}>
      {fetchError && (
        <p className="text-red-600 text-sm" role="alert">
          Unable to load payment page. Please try again.
        </p>
      )}
      {paymentError && !fetchError && (
        <p className="text-red-600 text-sm" role="alert">
          Payment was not completed. Please try again.
        </p>
      )}
      <button
        ref={triggerRef}
        type="button"
        className={cn(
          "inline-flex items-center justify-center rounded-md px-4 py-2 font-medium text-sm",
          "bg-blue-600 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50",
          elements["givebutterPaymentWidget.button"],
        )}
        onClick={openModal}
        disabled={!paymentUrl || !!fetchError}
        aria-label="Pay dues via Givebutter"
      >
        Pay Dues
      </button>

      {/* Native <dialog> modal — no extra dep, implicit role="dialog", backdrop
          managed by UA. aria-modal is explicit because some screen readers
          don't infer modal semantics from showModal() alone. */}
      <dialog
        ref={dialogRef}
        className="w-full max-w-lg rounded-lg p-0 backdrop:bg-black/50"
        onClose={onDialogClose}
        aria-label="Givebutter payment"
        aria-modal="true"
      >
        {isOpen && paymentUrl && (
          <>
            <div className="flex items-center justify-between border-b p-3">
              <span className="font-medium text-sm">Complete Payment</span>
              <button
                type="button"
                className="text-gray-400 hover:text-gray-600"
                onClick={requestClose}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {/*
              sandbox restricts the iframe to the minimum needed for a hosted
              payment page: scripts (Givebutter's checkout JS), forms (card
              entry), same-origin (their auth cookies), popups (3DS redirect),
              and modals (alerts). Notably absent: allow-top-navigation,
              which would let the iframe navigate the parent away from the
              camp's site. referrerPolicy keeps camp/portal subdomains out
              of Givebutter's Referer logs.
            */}
            <iframe
              ref={iframeRef}
              src={paymentUrl}
              title="Givebutter payment"
              className="h-[600px] w-full border-0"
              allow="payment"
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </>
        )}
      </dialog>
    </div>
  );
}
