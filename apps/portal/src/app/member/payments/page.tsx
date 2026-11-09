import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getMemberPaymentsPage, MemberPaymentsUnavailableError } from "@playa-os/portal-data/payments/member-page";
import { Button, Card } from "@playaos/ui-kit";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { PaymentHistory } from "@/components/payments/payment-history";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { getRequestEventScope } from "@/lib/request-event-scope";

/** The member's dues and payments for the rendered scope, through the loader the v1 API uses. */
async function loadPayments(orgId: string, profileId: string, scope: { year: number; eventId?: string }) {
  try {
    return await getMemberPaymentsPage({ orgId, profileId, scope });
  } catch (error) {
    // No dues row in this scope: the member has not joined it yet, as before.
    if (error instanceof MemberPaymentsUnavailableError) redirect("/apply");
    throw error;
  }
}

export default async function MemberPaymentsPage() {
  const { profileId, orgId, role } = await requireOrgContext();

  // ADR-132: the selected event's dues (or the year's single event, or the annual year).
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Payments</h1>
        <MemberScopeUnavailable scope={scope} action="/member/payments" />
      </div>
    );
  }

  const page = await loadPayments(orgId, profileId, {
    year: scope.year,
    eventId: scope.kind === "event" ? scope.event.id : undefined,
  });

  // The payment pages read ?eventId=, so an inferred single event survives the click (#2361 review).
  const payHref = (path: string) =>
    scope.kind === "event" ? `${path}?eventId=${encodeURIComponent(scope.event.id)}` : path;

  const duesStatus = {
    has_paid_base_dues: page.duesStatus.hasPaidBaseDues,
    has_paid_rv_dues: page.duesStatus.hasPaidRvDues,
    rv_type: page.duesStatus.rvType,
    total_paid: page.duesStatus.totalPaid,
    owns_rv_shelter: page.duesStatus.ownsRvShelter,
    rv_amperage: page.duesStatus.rvAmperage,
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Payments</h1>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Dues Status */}
        <Card title="Dues Status">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span>Base Dues</span>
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
                <Button asChild variant="primary">
                  <a href={payHref("/member/pay-dues")}>Pay Dues</a>
                </Button>
              )}
              {duesStatus.owns_rv_shelter && !duesStatus.has_paid_rv_dues && (
                <Button asChild variant="secondary">
                  <a href={payHref("/member/pay-rv-fees")}>Pay RV Fee</a>
                </Button>
              )}
            </div>
          )}
        </Card>

        {/* Payment History */}
        <PaymentHistory
          payments={page.payments.map((p) => ({
            id: p.id,
            amount: p.amount,
            payment_method: p.paymentMethod ?? "unknown",
            payment_status: p.paymentStatus ?? "completed",
            payment_date: p.paymentDate ?? null,
          }))}
        />
      </div>
    </div>
  );
}
