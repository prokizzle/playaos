"use client";

import { useMemo } from "react";

import { BanknotesIcon, CalculatorIcon, ChartBarIcon, UserGroupIcon } from "@heroicons/react/24/outline";

import { TransactionsTable, type TransactionsTableActions } from "@/components/admin/transactions-table";
import { StatCard } from "@/components/stat-card";
import { type PaymentTransaction, useRealtimePayments } from "@/hooks/use-realtime-payments";
import { computeTypeBreakdown, type TypeBreakdownItem } from "@/lib/payments/utils";

interface PaymentsDashboardWrapperProps {
  initialTransactions: PaymentTransaction[];
  typeBreakdown: TypeBreakdownItem[];
  year: number;
  actions?: TransactionsTableActions;
}

export function PaymentsDashboardWrapper({
  initialTransactions,
  typeBreakdown,
  year,
  actions,
}: PaymentsDashboardWrapperProps) {
  const { transactions, stats } = useRealtimePayments({
    initialTransactions,
    year,
  });
  const displayedTypeBreakdown = useMemo(
    () => computeTypeBreakdown(transactions, typeBreakdown),
    [transactions, typeBreakdown],
  );

  return (
    <>
      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard
          icon={BanknotesIcon}
          label="Total Collected"
          value={`$${stats.totalCollected.toLocaleString()}`}
          variant="success"
        />
        <StatCard icon={ChartBarIcon} label="Transactions" value={stats.transactionCount} />
        <StatCard icon={UserGroupIcon} label="Unique Members" value={stats.uniqueMembers} />
        <StatCard
          icon={CalculatorIcon}
          label="Avg per Member"
          value={`$${stats.uniqueMembers > 0 ? Math.round(stats.totalCollected / stats.uniqueMembers).toLocaleString() : 0}`}
        />
      </div>

      {/* Breakdown by Type */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h3 className="card-title text-base">Revenue by Type</h3>
          <div className="mt-2 grid grid-cols-2 gap-4 md:grid-cols-5">
            {displayedTypeBreakdown.map((item) => (
              <div key={`rev-by-type--${String(item.duesType)}--${item.type}`} className="rounded-lg bg-base-200 p-3">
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
          <TransactionsTable transactions={transactions} actions={actions} />
        </div>
      </div>
    </>
  );
}
