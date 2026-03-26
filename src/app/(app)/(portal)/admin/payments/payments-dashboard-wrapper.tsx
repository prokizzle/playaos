"use client";

import { useEffect, useRef, useState } from "react";

import { TransactionsTable } from "@/components/admin/transactions-table";
import { useRealtimePayments } from "@/hooks/use-realtime-payments";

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

interface TypeBreakdownItem {
  type: string;
  count: number;
  total: number;
}

interface PaymentsDashboardWrapperProps {
  initialTransactions: PaymentTransaction[];
  initialStats: PaymentStats;
  typeBreakdown: TypeBreakdownItem[];
  year: number;
}

export function PaymentsDashboardWrapper({
  initialTransactions,
  initialStats,
  typeBreakdown,
  year: _year,
}: PaymentsDashboardWrapperProps) {
  // Use Realtime as a signal only — raw Realtime rows don't have enriched fields
  // (memberName, memberEmail, etc.) that PaymentTransaction requires.
  // Always use server-enriched data for display; show a banner when new rows arrive.
  const realtimeSignal = useRealtimePayments({ initialData: [] });
  const [hasNewPayments, setHasNewPayments] = useState(false);
  const prevLengthRef = useRef(0);

  useEffect(() => {
    if (realtimeSignal.length > prevLengthRef.current) {
      prevLengthRef.current = realtimeSignal.length;
      setHasNewPayments(true);
    }
  }, [realtimeSignal.length]);

  // Always display server-enriched data
  const transactions = initialTransactions;
  const stats = initialStats;

  return (
    <>
      {/* New-payments notification banner */}
      {hasNewPayments && (
        <div role="alert" className="alert alert-info">
          <span>New payments received — refresh to see updates.</span>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Total Collected</p>
            <p className="font-bold text-2xl text-success">${stats.totalCollected.toLocaleString()}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Transactions</p>
            <p className="font-bold text-2xl">{stats.transactionCount}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Unique Members</p>
            <p className="font-bold text-2xl">{stats.uniqueMembers}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Avg per Member</p>
            <p className="font-bold text-2xl">
              ${stats.uniqueMembers > 0 ? Math.round(stats.totalCollected / stats.uniqueMembers).toLocaleString() : 0}
            </p>
          </div>
        </div>
      </div>

      {/* Breakdown by Type */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <h3 className="card-title text-base">Revenue by Type</h3>
          <div className="mt-2 grid grid-cols-2 gap-4 md:grid-cols-5">
            {typeBreakdown.map((item) => (
              <div key={item.type} className="rounded-lg bg-base-200 p-3">
                <p className="text-base-content/60 text-sm capitalize">{item.type}</p>
                <p className="font-bold text-lg">${item.total.toLocaleString()}</p>
                <p className="text-base-content/60 text-xs">{item.count} payments</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <h3 className="card-title text-base">Recent Transactions</h3>
          <TransactionsTable transactions={transactions} />
        </div>
      </div>
    </>
  );
}
