import { redirect } from "next/navigation";

import { RecordPaymentDialog, type RecordPaymentDialogActions } from "@/components/admin/record-payment-dialog";
import { UnmatchedRefundsPanel } from "@/components/admin/unmatched-refunds-panel";
import { PageHeader } from "@/components/page-header";
import { hasAdminRole } from "@/lib/auth/roles";
import type { PaymentTransaction } from "@/lib/payments/utils";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
import { resolveBackend } from "@/lib/playaos/flag";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

import {
  exportForMonarch,
  getMemberPayments,
  getUnmatchedRefunds,
  linkRefundToPayment,
  recordManualPayment,
  refundPayment,
} from "./actions";
import { MonarchExportButton } from "./monarch-export-button";
import { PaymentsDashboardWrapper } from "./payments-dashboard-wrapper";

interface DuesSummaryRow {
  dues_type: string | null;
  display_name: string | null;
  payment_count: number | null;
  total_collected: number | null;
}

type DuesPaymentRecord = Pick<
  Tables<"dues_payments">,
  "id" | "description" | "dues_type" | "total" | "created_at" | "year" | "user_id" | "paid_by_user_id" | "payment_id"
>;

type PaymentProfileRecord = Pick<Tables<"profiles">, "id" | "name" | "email">;
type PaymentRecord = Pick<Tables<"payments">, "id" | "payment_date" | "payment_method" | "payment_status">;

const uniqueIds = (ids: Array<string | null>): string[] => {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
};

const indexById = <T extends { id: string }>(rows: T[]): Map<string, T> => {
  return new Map(rows.map((row) => [row.id, row]));
};

async function loadPaymentPage() {
  if (resolveBackend("payments") === "playaos") {
    const data = await (await requirePlayaosFinance()).finance.page();
    return { ...data, transformedTransactions: data.transactions, paymentActions: { record: recordManualPayment } };
  }
  const supabase = await createClient();
  const serviceClient = createServiceClient();
  const year = new Date().getFullYear();

  // Get transaction records via service client (bypasses RLS — auth checked above)
  const { data: rawTransactions, error: txError } = await serviceClient
    .from("dues_payments")
    .select(
      `
      id,
      description,
      dues_type,
      total,
      created_at,
      year,
      user_id,
      paid_by_user_id,
      payment_id
    `,
    )
    .eq("year", year)
    .neq("dues_type", "other")
    .order("created_at", { ascending: false })
    .returns<DuesPaymentRecord[]>();

  if (txError) throw txError;
  const transactions = rawTransactions ?? [];
  const profileIds = uniqueIds(transactions.flatMap((t) => [t.user_id, t.paid_by_user_id]));
  const paymentIds = uniqueIds(transactions.map((t) => t.payment_id));

  const [profilesResult, paymentsResult] = await Promise.all([
    profileIds.length > 0
      ? serviceClient.from("profiles").select("id, name, email").in("id", profileIds).returns<PaymentProfileRecord[]>()
      : Promise.resolve({ data: [] as PaymentProfileRecord[], error: null }),
    paymentIds.length > 0
      ? serviceClient
          .from("payments")
          .select("id, payment_date, payment_method, payment_status")
          .in("id", paymentIds)
          .returns<PaymentRecord[]>()
      : Promise.resolve({ data: [] as PaymentRecord[], error: null }),
  ]);
  if (profilesResult.error) throw profilesResult.error;
  if (paymentsResult.error) throw paymentsResult.error;

  const profilesById = indexById(profilesResult.data ?? []);
  const paymentsById = indexById(paymentsResult.data ?? []);

  // Get summary by dues type (view bypasses RLS)
  const { data: summary } = await supabase
    .from("dues_summary")
    .select("*")
    .eq("year", year)
    .returns<DuesSummaryRow[]>();

  // Transform transactions for table (map snake_case → camelCase for PaymentTransaction)
  const transformedTransactions: PaymentTransaction[] = transactions.map((t) => {
    const member = t.user_id ? profilesById.get(t.user_id) : undefined;
    const paidBy = t.paid_by_user_id ? profilesById.get(t.paid_by_user_id) : undefined;
    const payment = t.payment_id ? paymentsById.get(t.payment_id) : undefined;

    return {
      id: t.id,
      userId: t.user_id,
      date: payment?.payment_date ?? t.created_at,
      memberName: member?.name ?? "Unknown",
      memberEmail: member?.email ?? "",
      description: t.description,
      duesType: t.dues_type,
      amount: t.total,
      paymentMethod: payment?.payment_method ?? "unknown",
      status: payment?.payment_status ?? "pending",
      paidByName: paidBy?.name ?? null,
      paymentId: t.payment_id,
    };
  });

  // Active profiles for RecordPaymentDialog. Refund-linking roster (active + inactive/pending) is built only when
  // unmatched refunds exist so we skip the inactive query and do not serialize members into the refund panel subtree.
  const [{ data: memberProfiles, error: memberProfilesError }, unmatchedRefunds] = await Promise.all([
    supabase.from("profiles").select("id, name, email").in("status", ["active"]).order("name"),
    getUnmatchedRefunds(),
  ]);
  if (memberProfilesError) throw memberProfilesError;

  const membersForPayment =
    memberProfiles?.map((p) => ({
      id: p.id,
      name: p.name || "",
      email: p.email,
      balance: 0, // No longer tracking balance
    })) || [];

  // Only assemble refund-linking membership when the panel renders (avoid extra payload & work otherwise).
  let membersForRefund: Array<{ id: string; name: string; email: string }> = [];
  if (unmatchedRefunds.length > 0) {
    const { data: inactiveProfiles, error: inactiveProfilesError } = await supabase
      .from("profiles")
      .select("id, name, email")
      .in("status", ["inactive", "pending"])
      .order("name");
    if (inactiveProfilesError) throw inactiveProfilesError;

    const allMembersForRefund = [...(memberProfiles ?? []), ...(inactiveProfiles ?? [])].sort((a, b) =>
      (a.name ?? "").localeCompare(b.name ?? ""),
    );
    membersForRefund = allMembersForRefund.map((p) => ({ id: p.id, name: p.name || "", email: p.email }));
  }

  // Actions passed to RecordPaymentDialog
  const paymentActions: RecordPaymentDialogActions = {
    record: recordManualPayment,
  };

  // Breakdown by type
  const typeBreakdown =
    summary
      ?.filter((s) => s.dues_type !== "other")
      .map((s) => ({
        duesType: s.dues_type,
        type: s.display_name || s.dues_type?.replace(/_/g, " ") || "Other",
        count: s.payment_count || 0,
        total: s.total_collected || 0,
      })) || [];

  return {
    year,
    transformedTransactions,
    membersForPayment,
    membersForRefund,
    unmatchedRefunds,
    typeBreakdown,
    paymentActions,
  };
}

export default async function AdminTransactionsPage() {
  // Finance role required for this page
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }
  const {
    year,
    transformedTransactions,
    membersForPayment,
    membersForRefund,
    unmatchedRefunds,
    typeBreakdown,
    paymentActions,
  } = await loadPaymentPage();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transactions"
        subtitle="Payment records from Givebutter and manual entries"
        actions={
          <>
            <MonarchExportButton actions={{ exportForMonarch }} />
            <RecordPaymentDialog members={membersForPayment} actions={paymentActions} />
          </>
        }
      />

      {unmatchedRefunds.length > 0 && (
        <UnmatchedRefundsPanel
          refunds={unmatchedRefunds}
          members={membersForRefund}
          actions={{ getMemberPayments, linkRefundToPayment }}
        />
      )}

      <PaymentsDashboardWrapper
        initialTransactions={transformedTransactions}
        typeBreakdown={typeBreakdown}
        year={year}
        actions={{ refundPayment }}
      />
    </div>
  );
}
