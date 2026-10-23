import { redirect } from "next/navigation";

import { DonationButton } from "@/components/payments/donation-button";
import { PaymentHistory } from "@/components/payments/payment-history";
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
  const { duesStatus, payments, donationWidgetId } = await loadPaymentsPage();

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Payments</h1>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Dues Status */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Camp investment</h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span>Base camp investment</span>
                <span className={`badge ${duesStatus.has_paid_base_dues ? "badge-success" : "badge-error"}`}>
                  {duesStatus.has_paid_base_dues ? "Paid" : "Unpaid"}
                </span>
              </div>
              {duesStatus.owns_rv_shelter && (
                <div className="flex items-center justify-between">
                  <span>RV Add-on ({duesStatus.rv_amperage ?? "?"}A)</span>
                  <span className={`badge ${duesStatus.has_paid_rv_dues ? "badge-success" : "badge-error"}`}>
                    {duesStatus.has_paid_rv_dues ? "Paid" : "Unpaid"}
                  </span>
                </div>
              )}
              <div className="divider my-1" />
              <div className="flex items-center justify-between">
                <span className="font-semibold">Total Paid</span>
                <span className="font-bold text-lg">${(duesStatus.total_paid ?? 0).toLocaleString()}</span>
              </div>
            </div>
            {(!duesStatus.has_paid_base_dues || (duesStatus.owns_rv_shelter && !duesStatus.has_paid_rv_dues)) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {!duesStatus.has_paid_base_dues && (
                  <a href="/member/pay-dues" className="btn btn-primary">
                    Pay camp investment
                  </a>
                )}
                {duesStatus.owns_rv_shelter && !duesStatus.has_paid_rv_dues && (
                  <a href="/member/pay-rv-fees" className="btn btn-secondary">
                    Pay RV Fee
                  </a>
                )}
              </div>
            )}
            {globalBackend() === "legacy" && duesStatus.has_paid_base_dues && donationWidgetId !== null && (
              <div className="mt-4">
                <DonationButton widgetId={donationWidgetId} backend={globalBackend()} />
              </div>
            )}
          </div>
        </div>

        {/* Payment History */}
        <PaymentHistory
          payments={(payments || []).map((p) => ({
            ...p,
            payment_method: p.payment_method ?? "unknown",
            payment_status: p.payment_status ?? "completed",
            payment_date: p.payment_date,
          }))}
        />
      </div>
    </div>
  );
}

async function loadPaymentsPage() {
  if (globalBackend() === "playaos") {
    const { domains } = await requirePlayaosMember();
    return domains.memberPayments.getOverview();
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

  return { duesStatus, payments, donationWidgetId };
}
