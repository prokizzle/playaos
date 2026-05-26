"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "../cn";
import { usePlayaOSContext } from "../context";
import { useAppearance } from "../hooks/useAppearance";

export interface DuesPaymentWidgetProps {
  /** Member JWT for the authenticated member. When omitted the widget shows tiers in read-only "sign in to pay" mode. */
  readonly memberToken?: string | null;
  /**
   * Stripe publishable key (pk_live_* / pk_test_*).
   * Required when `memberToken` is provided — used to initialize Stripe Elements.
   * Falls back to `process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` when omitted
   * (Next.js only; pass explicitly for other bundlers).
   */
  readonly stripePublishableKey?: string;
  /** Called when dues payment completes successfully. */
  readonly onSuccess?: () => void;
  /** Called when an unrecoverable error occurs. */
  readonly onError?: (error: Error) => void;
  /** Extra className on the outer container. */
  readonly className?: string;
}

interface Tier {
  id: string;
  name: string;
  amount: number;
  description: string;
  guideline: string;
}

type WidgetState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "tiers"; tiers: Tier[]; year: number }
  | { phase: "paying"; tierId: string; clientSecret: string; amount: number }
  | { phase: "success" };

function formatAmount(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 });
}

function formatTierAmount(dollars: number): string {
  return dollars.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 });
}

/**
 * Drop-in widget that lets a camp member pay dues directly on the camp's
 * embedded site using Stripe Elements.
 *
 * Flow:
 * 1. Loads tiers from the public embed endpoint (no auth required).
 * 2. Member selects a tier.
 * 3. A Stripe PaymentIntent is created via the authenticated embed endpoint.
 *    — requires `Authorization: Bearer <jwt>` — the consumer must supply
 *      `memberToken` once the member has authenticated (e.g. via popup auth).
 * 4. Stripe Elements renders inside a `<div>` (Stripe's own iframe handles
 *    card input; PCI SAQ-A compliant — card data never touches PlayaOS).
 * 5. `confirmPayment()` submits. On success `onSuccess` fires.
 *
 * ## Props
 *
 * | Prop | Required | Notes |
 * |---|---|---|
 * | `memberToken` | Conditional | Member JWT for the authenticated member. When omitted the widget shows tiers in read-only "sign in to pay" mode. |
 * | `onSuccess` | No | Callback on successful payment. |
 * | `onError` | No | Callback on unrecoverable error. |
 *
 * ## Appearance slots
 *
 * | Slot key | Applied to |
 * |---|---|
 * | `duesPaymentWidget.container` | Outer wrapper |
 * | `duesPaymentWidget.tierButton` | Each tier selection button |
 * | `duesPaymentWidget.payButton` | The "Pay" submit button |
 *
 * Throws if used outside `<PlayaOSProvider>`.
 */
export function DuesPaymentWidget({
  memberToken,
  stripePublishableKey,
  onSuccess,
  onError,
  className,
}: DuesPaymentWidgetProps) {
  const { apiKey, baseUrl } = usePlayaOSContext();
  const { elements } = useAppearance();

  const [state, setState] = useState<WidgetState>({ phase: "loading" });
  const [selectedTierId, setSelectedTierId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  // Refs typed as unknown to avoid biome noExplicitAny — narrowed at call sites via @ts-expect-error
  const stripeRef = useRef<unknown>(null);
  const stripeElementsRef = useRef<unknown>(null);
  const paymentElementRef = useRef<HTMLDivElement>(null);
  const paymentElRef = useRef<unknown>(null);
  // Derived outside the effect so TypeScript can express it in the dep array without
  // accessing a discriminated union member that doesn't exist on all branches.
  const stripeClientSecret = state.phase === "paying" ? state.clientSecret : undefined;

  // Fetch public tiers on mount. retryCount is a trigger dep — not used in the body.
  // biome-ignore lint/correctness/useExhaustiveDependencies: retryCount triggers re-fetch without being used inside the effect
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setState({ phase: "loading" });

    const url = `${baseUrl}/api/embed/v1/dues/tiers?camp_key=${encodeURIComponent(apiKey)}`;
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load tiers (${res.status})`);
        return res.json() as Promise<{ tiers: Tier[]; year: number }>;
      })
      .then(({ tiers, year }) => {
        if (cancelled) return;
        if (tiers.length === 0) {
          setState({ phase: "error", message: "No dues tiers are configured for this camp." });
        } else {
          setState({ phase: "tiers", tiers, year });
        }
      })
      .catch((err: unknown) => {
        if (cancelled || controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
        const msg = err instanceof Error ? err.message : "Could not load dues tiers.";
        setState({ phase: "error", message: msg });
        onError?.(err instanceof Error ? err : new Error(msg));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiKey, baseUrl, onError, retryCount]);

  // Load Stripe.js lazily when we transition to the "paying" phase.
  useEffect(() => {
    if (state.phase !== "paying") return;
    let cancelled = false;

    const load = async () => {
      const stripeKey =
        stripePublishableKey ??
        (typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY : undefined);
      if (!stripeKey) {
        setState({ phase: "error", message: "Stripe is not configured." });
        return;
      }

      // Load Stripe.js from CDN (whitelisted in embed CSP: script-src js.stripe.com).
      // Stripe attaches window.Stripe on load — poll briefly rather than a fixed delay.
      // No `integrity` (SRI) attribute: Stripe intentionally does not publish SRI hashes
      // because they push security fixes to js.stripe.com without requiring page changes.
      // See https://stripe.com/docs/security/guide#content-security-policy
      const existingScript = document.querySelector('script[src="https://js.stripe.com/v3/"]');
      if (!existingScript) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://js.stripe.com/v3/";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Failed to load Stripe.js"));
          document.head.appendChild(script);
        });
      } else {
        // Script tag already exists but may still be loading; wait for window.Stripe.
        await new Promise<void>((resolve) => {
          // @ts-expect-error — window.Stripe injected by js.stripe.com
          if (window.Stripe) {
            resolve();
            return;
          }
          existingScript.addEventListener("load", () => resolve(), { once: true });
        });
      }

      // @ts-expect-error — window.Stripe injected by js.stripe.com script
      const stripeJs = window.Stripe?.(stripeKey);
      if (cancelled || !stripeJs) return;

      stripeRef.current = stripeJs;
      const els = stripeJs.elements({ clientSecret: stripeClientSecret, appearance: { theme: "stripe" } });
      stripeElementsRef.current = els;
      const paymentEl = els.create("payment");
      paymentElRef.current = paymentEl;
      if (paymentElementRef.current) {
        paymentEl.mount(paymentElementRef.current);
      }
    };

    load().catch((err: unknown) => {
      if (cancelled) return;
      const msg = err instanceof Error ? err.message : "Failed to load payment form.";
      setState({ phase: "error", message: msg });
      onError?.(err instanceof Error ? err : new Error(msg));
    });

    return () => {
      cancelled = true;
      if (paymentElRef.current) {
        // @ts-expect-error — typed as unknown; Stripe Elements type
        paymentElRef.current.unmount();
        paymentElRef.current = null;
      }
    };
  }, [state.phase, stripeClientSecret, stripePublishableKey, onError]);

  const handleTierSelect = useCallback(
    async (tierId: string) => {
      if (!memberToken) {
        setSelectedTierId(tierId);
        return;
      }

      setState({ phase: "loading" });
      try {
        const res = await fetch(`${baseUrl}/api/embed/v1/dues/intent`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Camp-Key": apiKey,
            Authorization: `Bearer ${memberToken}`,
          },
          body: JSON.stringify({ tierId }),
        });

        if (!res.ok) {
          const { error } = (await res.json().catch(() => ({ error: "Payment setup failed" }))) as {
            error: string;
          };
          throw new Error(error);
        }

        const { clientSecret, amount } = (await res.json()) as { clientSecret: string; amount: number };
        setState({ phase: "paying", tierId, clientSecret, amount });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Payment setup failed.";
        setState({ phase: "error", message: msg });
        onError?.(err instanceof Error ? err : new Error(msg));
      }
    },
    [memberToken, apiKey, baseUrl, onError],
  );

  const handlePay = useCallback(async () => {
    if (!stripeRef.current || !stripeElementsRef.current) return;
    try {
      // @ts-expect-error — stripeRef is typed as unknown; narrowed via runtime window.Stripe guard above
      const { error } = await stripeRef.current.confirmPayment({
        elements: stripeElementsRef.current,
        confirmParams: { return_url: globalThis.location.href },
        redirect: "if_required",
      });
      if (error) {
        const msg = error.message ?? "Payment failed";
        setState({ phase: "error", message: msg });
        onError?.(new Error(msg));
      } else {
        setState({ phase: "success" });
        onSuccess?.();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Payment failed";
      setState({ phase: "error", message: msg });
      onError?.(err instanceof Error ? err : new Error(msg));
    }
  }, [onSuccess, onError]);

  if (state.phase === "loading") {
    return (
      <div
        className={cn(
          "animate-pulse p-6 text-center text-gray-400 text-sm",
          elements["duesPaymentWidget.container"],
          className,
        )}
      >
        Loading…
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <div
        className={cn(
          "rounded-lg border border-red-200 bg-red-50 p-4 text-red-700 text-sm",
          elements["duesPaymentWidget.container"],
          className,
        )}
      >
        <p>{state.message}</p>
        <button type="button" onClick={() => setRetryCount((c) => c + 1)} className="mt-2 underline hover:no-underline">
          Try again
        </button>
      </div>
    );
  }

  if (state.phase === "success") {
    return (
      <div
        className={cn(
          "rounded-lg border border-green-200 bg-green-50 p-6 text-center text-green-800",
          elements["duesPaymentWidget.container"],
          className,
        )}
      >
        <p className="font-semibold">✓ Dues paid!</p>
        <p className="mt-1 text-sm">Your payment was processed successfully.</p>
      </div>
    );
  }

  if (state.phase === "paying") {
    return (
      <div
        className={cn(
          "space-y-4 rounded-lg border bg-white p-6 shadow-sm",
          elements["duesPaymentWidget.container"],
          className,
        )}
      >
        <p className="font-medium text-gray-700 text-sm">Paying {formatAmount(state.amount)}</p>
        <div ref={paymentElementRef} className="min-h-[200px]" />
        <button
          type="button"
          onClick={handlePay}
          className={cn(
            "w-full rounded-md bg-blue-600 px-4 py-2 font-semibold text-sm text-white hover:bg-blue-700",
            elements["duesPaymentWidget.payButton"],
          )}
        >
          Pay {formatAmount(state.amount)}
        </button>
      </div>
    );
  }

  // phase === "tiers"
  return (
    <div
      className={cn(
        "space-y-3 rounded-lg border bg-white p-6 shadow-sm",
        elements["duesPaymentWidget.container"],
        className,
      )}
    >
      <h3 className="font-semibold text-base text-gray-900">Select a dues tier for {state.year}</h3>
      <div className="space-y-2">
        {state.tiers.map((tier) => (
          <button
            key={tier.id}
            type="button"
            onClick={() => handleTierSelect(tier.id)}
            className={cn(
              "flex w-full items-center justify-between rounded-md border px-4 py-3 text-left text-sm transition-colors hover:border-blue-500 hover:bg-blue-50",
              selectedTierId === tier.id && "border-blue-500 bg-blue-50",
              elements["duesPaymentWidget.tierButton"],
            )}
          >
            <span className="font-medium">{tier.name}</span>
            <span className="font-semibold text-gray-700">{formatTierAmount(tier.amount)}</span>
          </button>
        ))}
      </div>
      {!memberToken && <p className="mt-2 text-center text-gray-500 text-xs">Sign in to pay dues</p>}
    </div>
  );
}
