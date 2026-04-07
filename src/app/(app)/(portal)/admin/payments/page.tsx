import { redirect } from "next/navigation";

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { NoActiveYearBanner } from "@/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner";
import { RecordPaymentDialog, type RecordPaymentDialogActions } from "@/components/admin/record-payment-dialog";
import { RecordRefundDialog, type RecordRefundDialogActions } from "@/components/admin/record-refund-dialog";
import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { db } from "@/lib/drizzle";
import { duesPayments, duesSummary, payments, profiles } from "@/lib/drizzle/schema/schema";
import { getActiveYear, getPlanningYear } from "@/lib/queries/active-year";

import { recordManualPayment, recordRefund } from "./actions";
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
  const { orgId } = await requireOrgContext();

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Payments</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  const year = activeYear.year;

  // Get transaction records from dues_payments with explicit joins to avoid TypeScript recursion
  const memberProfiles = alias(profiles, "member_profiles");
  const paidByProfiles = alias(profiles, "paid_by_profiles");

  const transactionsRaw = await db
    .select({
      id: duesPayments.id,
      description: duesPayments.description,
      duesType: duesPayments.duesType,
      total: duesPayments.total,
      createdAt: duesPayments.createdAt,
      year: duesPayments.year,
      userId: duesPayments.userId,
      paidByUserId: duesPayments.paidByUserId,
      profileName: memberProfiles.name,
      profileEmail: memberProfiles.email,
      paidByName: paidByProfiles.name,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
    })
    .from(duesPayments)
    .leftJoin(memberProfiles, eq(duesPayments.userId, memberProfiles.id))
    .leftJoin(paidByProfiles, eq(duesPayments.paidByUserId, paidByProfiles.id))
    .leftJoin(payments, eq(duesPayments.paymentId, payments.id))
    .where(and(eq(duesPayments.year, year), eq(duesPayments.orgId, orgId)))
    .orderBy(desc(duesPayments.createdAt));

  const transactions: TransactionRow[] = transactionsRaw.map((t) => ({
    id: t.id,
    description: t.description,
    dues_type: t.duesType ?? null,
    total: t.total ? Number(t.total) : null,
    created_at: t.createdAt ?? null,
    year: t.year ?? null,
    user_id: t.userId ?? null,
    paid_by_user_id: t.paidByUserId ?? null,
    profile: t.profileEmail !== undefined ? { name: t.profileName ?? null, email: t.profileEmail ?? "" } : null,
    paid_by: t.paidByName !== undefined ? { name: t.paidByName ?? null } : null,
    payment:
      t.paymentDate !== undefined || t.paymentMethod !== undefined || t.paymentStatus !== undefined
        ? {
            payment_date: t.paymentDate ?? null,
            payment_method: t.paymentMethod ?? null,
            payment_status: t.paymentStatus ?? null,
          }
        : null,
  }));

  // Get summary by dues type using the dues_summary view
  const summaryRaw = await db
    .select({
      dues_type: duesSummary.duesType,
      payment_count: duesSummary.paymentCount,
      total_collected: duesSummary.totalCollected,
    })
    .from(duesSummary)
    .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId)));

  const summary: DuesSummaryRow[] = summaryRaw.map((s) => ({
    dues_type: s.dues_type,
    payment_count: s.payment_count ? Number(s.payment_count) : null,
    total_collected: s.total_collected ? Number(s.total_collected) : null,
  }));

  // Calculate totals
  const totalCollected = summary.reduce((sum, s) => sum + (s.total_collected || 0), 0);
  const transactionCount = transactions.length;

  // Get unique member IDs for realtime tracking
  const memberIds = [...new Set(transactions.map((t) => t.user_id).filter((id): id is string => id !== null))];
  const uniqueMembers = memberIds.length;

  // Transform transactions for table
  const transformedTransactions = transactions.map((t) => ({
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
  }));

  // Get members for manual payment dialog
  const profileRows = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(inArray(profiles.status, ["approved", "active"]), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));

  const membersForPayment = profileRows.map((p) => ({
    id: p.id,
    name: p.name || "",
    email: p.email,
    balance: 0, // No longer tracking balance
  }));

  // Actions passed to RecordPaymentDialog
  const paymentActions: RecordPaymentDialogActions = {
    record: recordManualPayment,
  };

  // Actions passed to RecordRefundDialog
  const refundActions: RecordRefundDialogActions = {
    record: recordRefund,
  };

  // Breakdown by type
  const typeBreakdown = summary.map((s) => ({
    type: s.dues_type?.replace(/_/g, " ") || "Other",
    count: s.payment_count || 0,
    total: s.total_collected || 0,
  }));

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Transactions</h1>
          <p className="text-base-content/60">Payment records from Givebutter and manual entries</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <MonarchExportButton />
          <RecordRefundDialog members={membersForPayment} actions={refundActions} />
          <RecordPaymentDialog members={membersForPayment} actions={paymentActions} />
        </div>
      </div>

      <PaymentsDashboardWrapper
        initialTransactions={transformedTransactions}
        initialStats={{ totalCollected, transactionCount, uniqueMembers }}
        typeBreakdown={typeBreakdown}
        year={year}
      />
    </div>
  );
}
