import Link from "next/link";
import { redirect } from "next/navigation";

import { listDuesSummary } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, payments, profiles } from "@playa-os/db/schema";
import { buildRefundablePaymentOptions } from "@playa-os/portal-data/billing/refund-ledger";
import { buildVoidablePaymentOptions } from "@playa-os/portal-data/billing/void-options";
import { RecordPaymentDialog, type RecordPaymentDialogActions } from "@playa-os/portal-ui/admin/record-payment-dialog";
import { RecordRefundDialog, type RecordRefundDialogActions } from "@playa-os/portal-ui/admin/record-refund-dialog";
import { VoidPaymentDialog, type VoidPaymentDialogActions } from "@playa-os/portal-ui/admin/void-payment-dialog";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { listActiveEventParticipantIds } from "@/lib/active-event-participants";
import { getFinancePaymentsPageScope, toPaymentScope } from "@/lib/finance-payments-scope";
import { eventScopeToken } from "@/lib/request-event-scope";

import { exportForMonarch, recordManualPayment, recordRefund, voidManualPayment } from "./actions";
import { duesLinesInScope } from "./dues-lines-scope";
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
  profile: { name: string | null; email: string | null } | null;
  paid_by: { name: string | null } | null;
  payment: { payment_date: string | null; payment_method: string | null; payment_status: string | null } | null;
}

interface DuesSummaryRow {
  dues_type: string | null;
  payment_count: number | null;
  total_collected: number | null;
}

export default async function AdminTransactionsPage() {
  // Same gate as every action this page binds: admin context plus the "finance" sub-role (ADR-132).
  const page = await getFinancePaymentsPageScope();
  if (!page) {
    redirect("/admin");
  }
  const { orgId, scope } = page;
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Payments</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/payments" feature="payments" />
        {/* Unattributed payments belong to no event yet, so the queue stays reachable here. */}
        <Link href="/admin/payments/unattributed" className="link text-sm">
          Unattributed payments
        </Link>
      </div>
    );
  }

  const year = scope.year;
  const paymentScope = toPaymentScope(scope);
  const scopeToken = eventScopeToken(scope);

  // Get transaction records from dues_payments with explicit joins to avoid TypeScript recursion
  const memberProfiles = alias(profiles, "member_profiles");
  const paidByProfiles = alias(profiles, "paid_by_profiles");

  const transactionsRaw = await dbAdmin
    .select({
      id: duesPayments.id,
      description: duesPayments.description,
      duesType: duesPayments.duesType,
      total: duesPayments.total,
      createdAt: duesPayments.createdAt,
      year: duesPayments.year,
      userId: duesPayments.userId,
      paidByUserId: duesPayments.paidByUserId,
      profileId: memberProfiles.id,
      profileName: memberProfiles.name,
      profileEmail: memberProfiles.email,
      paidById: paidByProfiles.id,
      paidByName: paidByProfiles.name,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
    })
    .from(duesPayments)
    .leftJoin(memberProfiles, and(eq(duesPayments.userId, memberProfiles.id), eq(memberProfiles.orgId, orgId)))
    .leftJoin(paidByProfiles, and(eq(duesPayments.paidByUserId, paidByProfiles.id), eq(paidByProfiles.orgId, orgId)))
    .leftJoin(payments, and(eq(duesPayments.paymentId, payments.id), eq(payments.orgId, orgId)))
    .where(and(duesLinesInScope(paymentScope), eq(duesPayments.orgId, orgId)))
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
    // leftJoin missing rows return `null` (not `undefined`) for projected columns, so
    // each join needs one sentinel that is non-null WHENEVER THE JOIN MATCHED. That has
    // to be the id: `email` is nullable since ADR-060 and `name` always was, so either
    // would report "no profile" for a member who joined fine but lacks that field —
    // rendering a real member as "Unknown".
    profile: t.profileId != null ? { name: t.profileName ?? null, email: t.profileEmail } : null,
    paid_by: t.paidById != null ? { name: t.paidByName } : null,
    payment:
      t.paymentDate != null || t.paymentMethod != null || t.paymentStatus != null
        ? {
            payment_date: t.paymentDate ?? null,
            payment_method: t.paymentMethod ?? null,
            payment_status: t.paymentStatus ?? null,
          }
        : null,
  }));

  // Summary by dues type: the event's dues summary view, or the year's annual one.
  const summaryRaw = await listDuesSummary(
    orgId,
    paymentScope.eventId ? { eventId: paymentScope.eventId } : { year: paymentScope.year },
  );

  const summary: DuesSummaryRow[] = summaryRaw.map((s) => ({
    dues_type: s.duesType,
    // Truthiness check turned legitimate 0s into null — payment_count and
    // total_collected are bigint/numeric columns where 0 is a valid value.
    payment_count: s.paymentCount != null ? Number(s.paymentCount) : null,
    total_collected: s.totalCollected != null ? Number(s.totalCollected) : null,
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
  const profileRows = await dbAdmin
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
    .from(profiles)
    .where(and(inArray(profiles.status, ["approved", "active"]), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));
  // An event payment can only cover someone taking part in that event; any camp member may pay it.
  const eventParticipants =
    scope.kind === "event"
      ? await listActiveEventParticipantIds(
          orgId,
          scope.event.id,
          profileRows.map((p) => p.id),
        )
      : null;

  const membersForPayment = profileRows.map((p) => ({
    id: p.id,
    name: p.name || "",
    email: p.email,
    status: p.status ?? "approved",
    balance: 0, // No longer tracking balance
  }));
  const recipientsForPayment = eventParticipants
    ? membersForPayment.filter((m) => eventParticipants.has(m.id))
    : membersForPayment;

  const refundPayerProfiles = alias(profiles, "refund_payer_profiles");
  const refundLedgerRows = await dbAdmin
    .select({
      paymentId: payments.id,
      memberId: duesPayments.userId,
      description: duesPayments.description,
      total: duesPayments.total,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
      rawWebhookData: payments.rawWebhookData,
      payerName: refundPayerProfiles.name,
    })
    .from(duesPayments)
    .innerJoin(payments, and(eq(duesPayments.paymentId, payments.id), eq(payments.orgId, orgId)))
    .leftJoin(
      refundPayerProfiles,
      and(eq(payments.userId, refundPayerProfiles.id), eq(refundPayerProfiles.orgId, orgId)),
    )
    .where(and(duesLinesInScope(paymentScope), eq(duesPayments.orgId, orgId)));

  const refundablePayments = buildRefundablePaymentOptions(refundLedgerRows);
  const refundableMemberIds = new Set(refundablePayments.map((payment) => payment.memberId));
  // Voidable payments are refundable manual ones, so their members are a subset of the refund list.
  const voidablePayments = buildVoidablePaymentOptions(refundLedgerRows);
  const voidableMemberIds = new Set(voidablePayments.map((payment) => payment.memberId));

  let refundEligibleMembers: Array<{ id: string; name: string; email: string | null; status: string }> = [];
  if (refundablePayments.length > 0) {
    // Bound the profile query to the refundable id set in SQL — was loading
    // every profile in the org and filtering in JS, which scales poorly.
    const refundableIds = [...refundableMemberIds];
    const refundProfileRows = await dbAdmin
      .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, refundableIds)))
      .orderBy(asc(profiles.name));

    refundEligibleMembers = refundProfileRows.map((p) => ({
      id: p.id,
      name: p.name || "",
      email: p.email,
      status: p.status ?? "approved",
    }));
  }

  // Actions passed to RecordPaymentDialog
  const paymentActions: RecordPaymentDialogActions = {
    record: recordManualPayment.bind(null, scopeToken),
  };

  // Actions passed to RecordRefundDialog
  const refundActions: RecordRefundDialogActions = {
    record: recordRefund.bind(null, scopeToken),
  };

  const voidActions: VoidPaymentDialogActions = {
    void: voidManualPayment.bind(null, scopeToken),
  };

  // Breakdown by type
  const typeBreakdown = summary.map((s) => ({
    type: s.dues_type?.replace(/_/g, " ") || "Other",
    count: s.payment_count || 0,
    total: s.total_collected || 0,
  }));

  // Keyed by scope: switching events remounts the payment and refund dialogs, so no draft
  // from event A is recorded against event B.
  return (
    <div key={scopeToken} className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Transactions</h1>
          <p className="text-base-content/60">Payment records from Givebutter and manual entries</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/payments/unattributed" className="link text-sm">
            Unattributed payments
          </Link>
          <MonarchExportButton actions={{ exportForMonarch }} />
          {refundablePayments.length > 0 && (
            <RecordRefundDialog
              members={refundEligibleMembers}
              refundablePayments={refundablePayments}
              actions={refundActions}
            />
          )}
          {voidablePayments.length > 0 && (
            <VoidPaymentDialog
              members={refundEligibleMembers.filter((member) => voidableMemberIds.has(member.id))}
              voidablePayments={voidablePayments}
              actions={voidActions}
            />
          )}
          <RecordPaymentDialog members={membersForPayment} recipients={recipientsForPayment} actions={paymentActions} />
        </div>
      </div>

      <PaymentsDashboardWrapper
        initialTransactions={transformedTransactions}
        initialStats={{ totalCollected, transactionCount, uniqueMembers }}
        typeBreakdown={typeBreakdown}
        year={year}
        orgId={orgId}
      />
    </div>
  );
}
