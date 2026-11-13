import { redirect } from "next/navigation";

import { ApiClientError, type MemberPaymentsOverview } from "@playaos/api-client";
import { MemberDuesSummary } from "@playaos/ui-kit";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { DonationButton } from "@/components/payments/donation-button";
import { logError } from "@/lib/errors/logger";
import {
  DEFAULT_MEMBER_DUES_STATUS,
  getMemberDuesStatus,
  type MemberDuesStatus,
} from "@/lib/payments/member-dues-status";
import { type EventSelectionScope, hrefInScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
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
  const read = await loadPaymentsPage();
  if (read === "pick") return <ScopeReloadNotice />;
  const { overview, scope } = read;
  if (!overview) {
    return (
      <ShellScopeMatch scope={scope}>
        <div className="container space-y-6 py-6">
          <h1 className="font-bold text-2xl">Payments</h1>
          <MemberDuesSummary data={null} />
        </div>
      </ShellScopeMatch>
    );
  }
  const { year, duesStatus, payments, donationWidgetId } = overview;
  const items = [
    {
      id: "base",
      label: "Base camp investment",
      status: duesStatus.hasPaidBaseDues ? ("paid" as const) : ("unpaid" as const),
      href: duesStatus.hasPaidBaseDues ? undefined : hrefInScope("/member/pay-dues", scope),
      actionLabel: "Pay camp investment",
    },
    ...(duesStatus.ownsRvShelter
      ? [
          {
            id: "rv",
            label: `RV Add-on (${duesStatus.rvAmperage ?? "?"}A)`,
            status: duesStatus.hasPaidRvDues ? ("paid" as const) : ("unpaid" as const),
            href: duesStatus.hasPaidRvDues ? undefined : hrefInScope("/member/pay-rv-fees", scope),
            actionLabel: "Pay RV Fee",
            actionVariant: "secondary" as const,
          },
        ]
      : []),
  ];
  return (
    <ShellScopeMatch scope={scope}>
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
    </ShellScopeMatch>
  );
}

type PaymentsOverview = MemberPaymentsOverview | Awaited<ReturnType<typeof loadLegacyPaymentsPage>>;

/**
 * The overview for the member shell's selected event (#2509 review round 5), so a year with several
 * events shows the reload notice, not the error boundary; without a selection, the active year as
 * before. `overview` is null when PlayaOS reports payments unavailable.
 */
async function loadPaymentsPage(): Promise<
  { overview: PaymentsOverview | null; scope: EventSelectionScope | undefined } | "pick"
> {
  if (globalBackend() === "playaos") {
    const { domains } = await requirePlayaosMember();
    const loaded = await loadInSelectedScope(domains, async (scope) => {
      try {
        return await domains.memberPayments.getOverviewData(scope);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 503 && error.code === "PAYMENT_UNAVAILABLE") {
          return null;
        }
        throw error;
      }
    });
    if (loaded.kind === "pick") return "pick";
    return { overview: loaded.value, scope: loaded.scope };
  }
  return { overview: await loadLegacyPaymentsPage(), scope: undefined };
}

async function loadLegacyPaymentsPage() {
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
