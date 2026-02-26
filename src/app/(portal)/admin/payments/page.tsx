import { redirect } from "next/navigation";

import { RecordPaymentDialog, type RecordPaymentDialogActions } from "@/components/admin/record-payment-dialog";
import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { recordManualPayment } from "./actions";
import { MonarchExportButton } from "./monarch-export-button";
import { PaymentsDashboardWrapper } from "./payments-dashboard-wrapper";

// Types for transaction data to avoid TypeScript recursion issues
interface TransactionRow {
  id: string;
  description: string | null;
  dues_type: string | null;
  total: number | null;
  created_at: string | null;
  year: number | null;
  user_id: string | null;
  paid_by_user_id: string | null;
  profile: { name: string | null; email: string } | null;
  paid_by: { name: string | null } | null;
  payment: { payment_date: string | null; payment_method: string | null; payment_status: string | null } | null;
}

interface DuesSummaryRow {
  dues_type: string | null;
  payment_count: number | null;
  total_collected: number | null;
}

export default async function AdminTransactionsPage() {
  // Finance role required for this page
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get transaction records from dues_payments
  // @ts-expect-error — complex FK join hints cause TS2589 (excessive type depth)
  const { data: transactionsRaw } = await supabase
    .from("dues_payments")
    .select(`
      id,
      description,
      dues_type,
      total,
      created_at,
      year,
      user_id,
      paid_by_user_id,
      profile:profiles!dues_payments_user_id_fkey(name, email),
      paid_by:profiles!dues_payments_paid_by_user_id_fkey(name),
      payment:payments!dues_payments_payment_id_fkey(payment_date, payment_method, payment_status)
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  const transactions = (transactionsRaw ?? []) as TransactionRow[];

  // Get summary by dues type
  const { data: summary } = await supabase
    .from("dues_summary")
    .select("*")
    .eq("year", year)
    .returns<DuesSummaryRow[]>();

  // Calculate totals
  const totalCollected = summary?.reduce((sum, s) => sum + (s.total_collected || 0), 0) || 0;
  const transactionCount = transactions?.length || 0;

  // Get unique member IDs for realtime tracking
  const memberIds = [...new Set(transactions.map((t) => t.user_id).filter((id): id is string => id !== null))];
  const uniqueMembers = memberIds.length;

  // Transform transactions for table
  const transformedTransactions =
    transactions?.map((t) => {
      return {
        id: t.id,
        date: t.payment?.payment_date || t.created_at,
        memberName: t.profile?.name || "Unknown",
        memberEmail: t.profile?.email || "",
        description: t.description,
        duesType: t.dues_type,
        amount: t.total || 0,
        paymentMethod: t.payment?.payment_method || "unknown",
        status: t.payment?.payment_status || "pending",
        paidByName: t.paid_by?.name || null,
      };
    }) || [];

  // Get members for manual payment dialog
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, name, email")
    .in("status", ["approved", "active"])
    .order("name");

  const membersForPayment =
    profiles?.map((p) => ({
      id: p.id,
      name: p.name || "",
      email: p.email,
      balance: 0, // No longer tracking balance
    })) || [];

  // Actions passed to RecordPaymentDialog
  const paymentActions: RecordPaymentDialogActions = {
    record: recordManualPayment,
  };

  // Breakdown by type
  const typeBreakdown =
    summary?.map((s) => ({
      type: s.dues_type?.replace(/_/g, " ") || "Other",
      count: s.payment_count || 0,
      total: s.total_collected || 0,
    })) || [];

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Transactions</h1>
          <p className="text-base-content/60">Payment records from Givebutter and manual entries</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <MonarchExportButton />
          <RecordPaymentDialog members={membersForPayment} actions={paymentActions} />
        </div>
      </div>

      <PaymentsDashboardWrapper
        initialTransactions={transformedTransactions}
        initialStats={{ totalCollected, transactionCount, uniqueMembers }}
        initialMemberIds={memberIds}
        typeBreakdown={typeBreakdown}
        year={year}
      />
    </div>
  );
}
