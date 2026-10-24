import { redirect } from "next/navigation";

import { ApiClientError } from "@playaos/api-client";
import { MemberDuesSummary } from "@playaos/ui-kit";

import { DonationButton } from "@/components/payments/donation-button";
import { logError } from "@/lib/errors/logger";
import {
  DEFAULT_MEMBER_DUES_STATUS,
  getMemberDuesStatus,
  type MemberDuesStatus,
} from "@/lib/payments/member-dues-status";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

/**
 * Render the member Payments page, displaying dues status, conditional payment actions, an optional donation widget, and payment history.
 *
 * Loads the authenticated user, the member's dues status, the user's payment history, and the current year's active donation widget configuration.
 * Redirects to `/login` when no authenticated user is present.
 *
 * @returns The JSX for the Payments page
 */
export default async function MemberPaymentsPage() {
  const overview = await loadPaymentsPage();
  if (!overview) {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Payments</h1>
        <MemberDuesSummary data={null} />
      </div>
    );
  }
  const { year, duesStatus, payments, donationWidgetId } = overview;
  const items = [
    {
      id: "base",
      label: "Base camp investment",
      status: duesStatus.hasPaidBaseDues ? ("paid" as const) : ("unpaid" as const),
      href: duesStatus.hasPaidBaseDues ? undefined : "/member/pay-dues",
      actionLabel: "Pay camp investment",
    },
    ...(duesStatus.ownsRvShelter
      ? [
          {
            id: "rv",
            label: `RV Add-on (${duesStatus.rvAmperage ?? "?"}A)`,
            status: duesStatus.hasPaidRvDues ? ("paid" as const) : ("unpaid" as const),
            href: duesStatus.hasPaidRvDues ? undefined : "/member/pay-rv-fees",
            actionLabel: "Pay RV Fee",
            actionVariant: "secondary" as const,
          },
        ]
      : []),
  ];
  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Payments</h1>
      <MemberDuesSummary
        data={{ year, items, totalPaid: duesStatus.totalPaid, history: payments }}
        footer={
          globalBackend() === "legacy" && duesStatus.hasPaidBaseDues && donationWidgetId !== null ? (
            <DonationButton widgetId={donationWidgetId} backend="legacy" />
          ) : undefined
        }
      />
    </div>
  );
}

async function loadPaymentsPage() {
  if (globalBackend() === "playaos") {
    const { domains } = await requirePlayaosMember();
    try {
      return await domains.memberPayments.getOverviewData();
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 503 && error.code === "PAYMENT_UNAVAILABLE") return null;
      throw error;
    }
  }
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const duesStatusResult = await getMemberDuesStatus(supabase, user.id);
  if (duesStatusResult.error) {
    logError(duesStatusResult.error, { action: "memberPayments.duesStatus", userId: user.id });
  }
  const duesStatus: MemberDuesStatus = duesStatusResult.data ?? DEFAULT_MEMBER_DUES_STATUS;

  const { data: payments } = await supabase
    .from("payments")
    .select("id, amount, payment_method, payment_status, payment_date")
    .eq("user_id", user.id)
    .order("payment_date", { ascending: false });

  const year = new Date().getFullYear();
  const { data: donationWidgetRow, error: widgetError } = await supabase
    .from("givebutter_widgets")
    .select("widget_id")
    .eq("year", year)
    .eq("is_active", true)
    .eq("category", "donation")
    .eq("tier_key", "default")
    .maybeSingle();

  if (widgetError) {
    logError(widgetError, {
      action: "memberPayments.widgetQuery",
      userId: user.id,
      extra: { table: "givebutter_widgets", year },
    });
  }

  const donationWidgetId = donationWidgetRow?.widget_id ?? null;

  return {
    year,
    duesStatus: {
      hasPaidBaseDues: duesStatus.has_paid_base_dues,
      hasPaidRvDues: duesStatus.has_paid_rv_dues,
      ownsRvShelter: duesStatus.owns_rv_shelter,
      rvAmperage: duesStatus.rv_amperage,
      totalPaid: duesStatus.total_paid,
    },
    payments: (payments ?? []).map((payment) => ({
      id: payment.id,
      amount: payment.amount,
      paymentMethod: payment.payment_method,
      paymentStatus: payment.payment_status,
      paymentDate: payment.payment_date,
    })),
    donationWidgetId,
  };
}
