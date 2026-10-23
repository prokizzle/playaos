"use client";

import { useEffect, useRef, useState } from "react";

import { logError, logWarning } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/client";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLL_INTERVAL_MS = 3_000;
// After an INSERT arrives, wait this long before fetching all categories. Multi-line
// payments (base + RV + donation) insert one row per line item — sequentially, not in
// a single transaction — so the Realtime events arrive a few ms apart. Debouncing
// collapses N events into one fetch that sees the full row set instead of racing the
// inserter.
const INSERT_DEBOUNCE_MS = 500;

export interface PaymentSuccessResult {
  paid: boolean;
  /** Distinct non-null category values from the user's dues_payments rows for the year. */
  paidCategories: string[];
}

function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/**
 * Subscribe to Supabase Realtime for a dues_payments INSERT matching the current user.
 * Returns `{ paid, paidCategories }` once a payment row appears.
 * `paidCategories` reflects all distinct category values (e.g. "base_dues", "rv_dues")
 * so the success screen can show type-aware messaging.
 *
 * Falls back to REST polling if the Realtime WebSocket transport fails (e.g. on mobile
 * networks where WebSocket connections are unreliable).
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function extractCategories(rows: ReadonlyArray<{ category: string | null }> | null | undefined): string[] {
  return [...new Set((rows ?? []).map((r) => r.category).filter(isNonEmptyString))];
}

export function usePaymentSuccess(userId: string, year: number): PaymentSuccessResult {
  const [paid, setPaid] = useState(false);
  const [paidCategories, setPaidCategories] = useState<string[]>([]);
  const resolvedRef = useRef(false);

  useEffect(() => {
    // Reset state when userId or year changes so a stale result doesn't leak.
    resolvedRef.current = false;
    setPaid(false);
    setPaidCategories([]);

    // In Storyblok Visual Editor preview (and any other non-auth contexts), userId
    // can be a sentinel like "preview" instead of a real UUID. Using that value in
    // a Realtime filter against a uuid column causes Postgres 22P02 errors.
    //
    // Guard here so we only subscribe when we have a real Supabase user ID.
    if (!isValidUuid(userId)) {
      return;
    }

    const supabase = createClient();
    let pollIntervalId: ReturnType<typeof setInterval> | null = null;
    let insertDebounceId: ReturnType<typeof setTimeout> | null = null;
    // Effect-scoped cancellation flag — set on cleanup so in-flight async
    // fetchAllCategories() resolutions don't call markPaid() after unmount
    // or after userId/year changes mid-flight.
    let cancelled = false;

    function stopPolling() {
      if (pollIntervalId !== null) {
        clearInterval(pollIntervalId);
        pollIntervalId = null;
      }
    }

    function clearInsertDebounce() {
      if (insertDebounceId !== null) {
        clearTimeout(insertDebounceId);
        insertDebounceId = null;
      }
    }

    function markPaid(categories: string[]) {
      if (cancelled) return;
      if (!resolvedRef.current) {
        resolvedRef.current = true;
        setPaid(true);
      }
      // Always update categories with the latest fetch — even after the initial
      // `paid` flip, a later debounced fetch may surface additional line items
      // that hadn't been written to the DB yet at the first fetch.
      setPaidCategories(categories);
      // Once resolved, no further polling work is needed.
      stopPolling();
    }

    async function fetchAllCategories(): Promise<string[]> {
      const { data, error } = await supabase
        .from("dues_payments")
        .select("category")
        .eq("user_id", userId)
        .eq("year", year)
        .not("refunded", "eq", true);
      if (error) {
        logError(error, { action: "usePaymentSuccess.fetchCategories", extra: { userId, year } });
        return [];
      }
      return extractCategories(data);
    }

    async function pollForPayment() {
      try {
        const { data, error } = await supabase
          .from("dues_payments")
          .select("category")
          .eq("user_id", userId)
          .eq("year", year)
          .not("refunded", "eq", true);

        if (error) {
          logError(error, { action: "usePaymentSuccess.poll", extra: { userId, year } });
          return;
        }

        if (data && data.length > 0) {
          markPaid(extractCategories(data));
        }
      } catch (err) {
        logError(err, { action: "usePaymentSuccess.poll", extra: { userId, year } });
      }
    }

    function startPolling() {
      if (pollIntervalId !== null) return; // already polling
      pollIntervalId = setInterval(() => {
        void pollForPayment();
      }, POLL_INTERVAL_MS);
    }

    const channel = supabase
      .channel(`dues-paid-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "dues_payments",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (cancelled) return;
          const row = payload.new as { year: number | null };
          if (row.year !== year) return;
          // Debounce the fetch so multi-line-item payments (one INSERT per line item,
          // inserted sequentially by the webhook handler) collapse into a single
          // query that sees the full row set instead of racing the inserter.
          clearInsertDebounce();
          insertDebounceId = setTimeout(() => {
            insertDebounceId = null;
            void fetchAllCategories().then((categories) => markPaid(categories));
          }, INSERT_DEBOUNCE_MS);
        },
      )
      .subscribe((status, err) => {
        if (err) {
          // A dropped Realtime transport (e.g. WebSocket "socket closed: 1006" on mobile/flaky
          // networks, or CHANNEL_ERROR) is expected and self-healing — we fall back to REST
          // polling right below so the user still sees the success screen. Log at warning level
          // (Axiom only) so these transient, already-handled disconnects don't page Sentry.
          // See WAFFLES-ADMIN-81.
          logWarning("Realtime subscribe failed; falling back to polling", {
            action: "usePaymentSuccess.subscribe",
            extra: { status, userId, error: err instanceof Error ? err.message : String(err) },
          });
          startPolling();
        }
      });

    return () => {
      cancelled = true;
      clearInsertDebounce();
      stopPolling();
      void supabase.removeChannel(channel);
    };
  }, [userId, year]);

  return { paid, paidCategories };
}
