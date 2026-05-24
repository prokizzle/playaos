import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { memberDuesStatus, payments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, desc, eq } from "drizzle-orm";

import { PaymentHistory } from "@/components/payments/payment-history";

export default async function MemberPaymentsPage() {
  const { profileId, orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Get dues status from the member_dues_status view
  const duesStatusRow = await db
    .select({
      hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
      hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
      rvType: memberDuesStatus.rvType,
      totalPaid: memberDuesStatus.totalPaid,
      ownsRvShelter: memberDuesStatus.ownsRvShelter,
      rvAmperage: memberDuesStatus.rvAmperage,
    })
    .from(memberDuesStatus)
    .where(
      and(
        eq(memberDuesStatus.userId, profileId),
        eq(memberDuesStatus.orgId, orgId),
        eq(memberDuesStatus.year, currentYear),
      ),
    )
    .limit(1)
    .then((rows) => rows[0] ?? null);

  if (!duesStatusRow) redirect("/apply");

  const paymentsRaw = await db
    .select({
      id: payments.id,
      amount: payments.amount,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
      paymentDate: payments.paymentDate,
    })
    .from(payments)
    .where(and(eq(payments.userId, profileId), eq(payments.orgId, orgId)))
    .orderBy(desc(payments.paymentDate));

  const duesStatus = {
    has_paid_base_dues: duesStatusRow.hasPaidBaseDues ?? false,
    has_paid_rv_dues: duesStatusRow.hasPaidRvDues ?? false,
    rv_type: duesStatusRow.rvType ?? null,
    total_paid: duesStatusRow.totalPaid ? Number(duesStatusRow.totalPaid) : 0,
    owns_rv_shelter: duesStatusRow.ownsRvShelter ?? false,
    rv_amperage: duesStatusRow.rvAmperage ?? null,
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Payments</h1>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Dues Status */}
        <SectionCard title="Dues Status">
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
                <a href="/member/pay-dues" className="btn btn-primary">
                  Pay Dues
                </a>
              )}
              {duesStatus.owns_rv_shelter && !duesStatus.has_paid_rv_dues && (
                <a href="/member/pay-rv-fees" className="btn btn-secondary">
                  Pay RV Fee
                </a>
              )}
            </div>
          )}
        </SectionCard>

        {/* Payment History */}
        <PaymentHistory
          payments={paymentsRaw.map((p) => ({
            id: p.id,
            amount: Number(p.amount),
            payment_method: p.paymentMethod ?? "unknown",
            payment_status: p.paymentStatus ?? "completed",
            payment_date: p.paymentDate ?? new Date().toISOString(),
          }))}
        />
      </div>
    </div>
  );
}
