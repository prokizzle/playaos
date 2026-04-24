"use client";

import { useEffect, useRef, useState } from "react";

import { DollarSign, Receipt, UserRoundCheck, Users } from "lucide-react";

import { TransactionsTable } from "@/components/admin/transactions-table";
import { StatCard } from "@/components/ui/stat-card";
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
        <StatCard
          icon={DollarSign}
          label="Total Collected"
          value={`$${stats.totalCollected.toLocaleString()}`}
          sub="All completed payments"
          variant="success"
        />
        <StatCard
          icon={Receipt}
          label="Transactions"
          value={String(stats.transactionCount)}
          sub="Recorded payment events"
        />
        <StatCard
          icon={Users}
          label="Unique Members"
          value={String(stats.uniqueMembers)}
          sub="Members with payment activity"
        />
        <StatCard
          icon={UserRoundCheck}
          label="Avg per Member"
          value={`$${stats.uniqueMembers > 0 ? Math.round(stats.totalCollected / stats.uniqueMembers).toLocaleString() : 0}`}
          sub="Average collected per paying member"
        />
      </div>

      {/* Breakdown by Type */}
      <div className="card bg-base-100 shadow">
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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h3 className="card-title text-base">Recent Transactions</h3>
          <TransactionsTable transactions={transactions} />
        </div>
      </div>
    </>
  );
}
