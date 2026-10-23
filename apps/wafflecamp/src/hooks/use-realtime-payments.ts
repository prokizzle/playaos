"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";
import { computeStats, type PaymentTransaction, upsertTransaction } from "@/lib/payments/utils";
import { usePlayaosBackend } from "@/lib/playaos/backend-context";

import { useRealtimeChannel } from "./use-realtime-channel";

export type { PaymentStats, PaymentTransaction } from "@/lib/payments/utils";

interface UseRealtimePaymentsOptions {
  initialTransactions: PaymentTransaction[];
  year: number;
}

interface DuesPaymentRealtimeRow {
  id: string;
  user_id: string | null;
  paid_by_user_id: string | null;
  description: string | null;
  dues_type: string | null;
  total: number | string | null;
  created_at: string | null;
  year: number | null;
  payment_id: string | null;
}

export function useRealtimePayments({ initialTransactions, year }: UseRealtimePaymentsOptions) {
  const [transactions, setTransactions] = useState<PaymentTransaction[]>(initialTransactions);
  const stats = useMemo(() => computeStats(transactions), [transactions]);

  const backend = usePlayaosBackend();
  useEffect(() => {
    if (backend === "playaos") setTransactions(initialTransactions);
  }, [initialTransactions, backend]);

  const createChannel = useCallback(
    (supabase: SupabaseClient) => {
      let isMounted = true;
      let pendingRows: DuesPaymentRealtimeRow[] = [];
      let timeoutId: NodeJS.Timeout | null = null;
      let processing = false;

      async function processBatch() {
        if (!isMounted || pendingRows.length === 0) return;
        if (processing) {
          return;
        }
        processing = true;
        const batch = [...pendingRows];
        pendingRows = [];

        try {
          // Extract unique IDs to fetch
          const userIds = Array.from(
            new Set(
              [...batch.map((r) => r.user_id), ...batch.map((r) => r.paid_by_user_id)].filter(Boolean) as string[],
            ),
          );

          const paymentIds = Array.from(new Set(batch.map((r) => r.payment_id).filter(Boolean) as string[]));

          // Batch fetch profiles
          const profilesMap = new Map<string, { name: string; email: string }>();
          if (userIds.length > 0) {
            const { data: profiles } = await supabase.from("profiles").select("id, name, email").in("id", userIds);

            if (profiles) {
              for (const p of profiles) {
                profilesMap.set(p.id, { name: p.name ?? "Unknown", email: p.email ?? "" });
              }
            }
          }

          // Batch fetch payments
          const paymentsMap = new Map<string, { date: string | null; method: string | null; status: string | null }>();
          if (paymentIds.length > 0) {
            const { data: payments } = await supabase
              .from("payments")
              .select("id, payment_date, payment_method, payment_status")
              .in("id", paymentIds);

            if (payments) {
              for (const p of payments) {
                paymentsMap.set(p.id, {
                  date: p.payment_date,
                  method: p.payment_method,
                  status: p.payment_status,
                });
              }
            }
          }

          if (!isMounted) return;

          // Hydrate and update state
          setTransactions((prev) => {
            let next = [...prev];
            for (const row of batch) {
              const profile = row.user_id ? profilesMap.get(row.user_id) : undefined;
              const paidByProfile = row.paid_by_user_id ? profilesMap.get(row.paid_by_user_id) : undefined;
              const payment = row.payment_id ? paymentsMap.get(row.payment_id) : undefined;

              const tx: PaymentTransaction = {
                id: row.id,
                userId: row.user_id,
                date: payment?.date || row.created_at,
                memberName: profile?.name ?? "Unknown",
                memberEmail: profile?.email ?? "",
                description: row.description,
                duesType: row.dues_type,
                amount: Number(row.total) || 0,
                paymentMethod: payment?.method ?? "unknown",
                status: payment?.status ?? "pending",
                paidByName: paidByProfile?.name ?? null,
                paymentId: row.payment_id,
              };
              next = upsertTransaction(next, tx);
            }
            return next;
          });
        } catch (error) {
          logError(error, { action: "useRealtimePayments.processBatch" });
        } finally {
          processing = false;
          if (isMounted && pendingRows.length > 0) {
            queueMicrotask(() => {
              void processBatch();
            });
          }
        }
      }

      function handleDuesPaymentChange(payload: { new: Record<string, unknown> }) {
        const row = payload.new as unknown as DuesPaymentRealtimeRow;

        // Realtime filter should match `year`; keep this check for test doubles and hot reloads.
        if (row.year !== year) return;

        pendingRows.push(row);

        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = setTimeout(processBatch, 200);
      }

      const yearFilter = `year=eq.${year}`;
      const channel = supabase
        .channel("payments-realtime")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "dues_payments", filter: yearFilter },
          handleDuesPaymentChange,
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "dues_payments", filter: yearFilter },
          handleDuesPaymentChange,
        );

      // Override unsubscribe to set mounted flag to false
      const originalUnsubscribe = channel.unsubscribe.bind(channel);
      channel.unsubscribe = () => {
        isMounted = false;
        if (timeoutId) clearTimeout(timeoutId);
        return originalUnsubscribe();
      };

      return channel;
    },
    [year],
  );

  useRealtimeChannel({
    name: "payments-realtime",
    createChannel,
    deps: [year],
  });

  return { transactions, stats };
}
