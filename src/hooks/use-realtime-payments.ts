"use client";

import { useCallback, useRef, useState } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import { useRealtimeChannel } from "./use-realtime-channel";

export interface PaymentTransaction {
  id: string;
  date: string | null;
  memberName: string;
  memberEmail: string;
  description: string | null;
  duesType: string | null;
  amount: number;
  paymentMethod: string;
  status: string;
  paidByName?: string | null;
}

export interface PaymentStats {
  totalCollected: number;
  transactionCount: number;
  uniqueMembers: number;
}

interface UseRealtimePaymentsOptions {
  initialTransactions: PaymentTransaction[];
  initialStats: PaymentStats;
  initialMemberIds: string[];
  year: number;
}

export function useRealtimePayments({
  initialTransactions,
  initialStats,
  initialMemberIds,
  year,
}: UseRealtimePaymentsOptions) {
  const [transactions, setTransactions] = useState<PaymentTransaction[]>(initialTransactions);
  const [stats, setStats] = useState<PaymentStats>(initialStats);
  const memberIdSetRef = useRef(new Set(initialMemberIds));

  const createChannel = useCallback(
    (supabase: SupabaseClient) =>
      supabase
        .channel("payments-realtime")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "dues_payments" }, async (payload) => {
          const row = payload.new as {
            id: string;
            user_id: string | null;
            paid_by_user_id: string | null;
            description: string | null;
            dues_type: string | null;
            total: number | null;
            created_at: string | null;
            year: number | null;
            payment_id: string | null;
          };

          // Filter to current year client-side
          if (row.year !== year) return;

          // Fetch member profile
          let memberName = "Unknown";
          let memberEmail = "";
          if (row.user_id) {
            const { data: profile } = await supabase
              .from("profiles")
              .select("name, email")
              .eq("id", row.user_id)
              .single();
            memberName = profile?.name ?? "Unknown";
            memberEmail = profile?.email ?? "";
          }

          // Fetch paid-by profile
          let paidByName: string | null = null;
          if (row.paid_by_user_id) {
            const { data: paidBy } = await supabase
              .from("profiles")
              .select("name")
              .eq("id", row.paid_by_user_id)
              .single();
            paidByName = paidBy?.name ?? null;
          }

          // Fetch payment details if available
          let paymentDate: string | null = null;
          let paymentMethod = "unknown";
          let paymentStatus = "completed";
          if (row.payment_id) {
            const { data: payment } = await supabase
              .from("payments")
              .select("payment_date, payment_method, payment_status")
              .eq("id", row.payment_id)
              .single();
            if (payment) {
              paymentDate = payment.payment_date as string | null;
              paymentMethod = (payment.payment_method as string) ?? "unknown";
              paymentStatus = (payment.payment_status as string) ?? "completed";
            }
          }

          const newTx: PaymentTransaction = {
            id: row.id,
            date: paymentDate || row.created_at,
            memberName,
            memberEmail,
            description: row.description,
            duesType: row.dues_type,
            amount: row.total || 0,
            paymentMethod,
            status: paymentStatus,
            paidByName,
          };

          setTransactions((prev) => {
            if (prev.some((t) => t.id === newTx.id)) return prev;
            return [newTx, ...prev];
          });

          // Update stats
          const isNewMember = row.user_id ? !memberIdSetRef.current.has(row.user_id) : false;
          if (row.user_id && isNewMember) {
            memberIdSetRef.current.add(row.user_id);
          }

          setStats((prev) => ({
            totalCollected: prev.totalCollected + (row.total || 0),
            transactionCount: prev.transactionCount + 1,
            uniqueMembers: isNewMember ? prev.uniqueMembers + 1 : prev.uniqueMembers,
          }));
        }),
    [year],
  );

  useRealtimeChannel({
    name: "payments-realtime",
    createChannel,
    deps: [year],
  });

  return { transactions, stats };
}
