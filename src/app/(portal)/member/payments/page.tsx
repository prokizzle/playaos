import { redirect } from "next/navigation";

import { PaymentHistory } from "@/components/payments/payment-history";
import { createClient } from "@/lib/supabase/server";

interface DuesStatusRow {
  has_paid_base_dues: boolean;
  has_paid_rv_dues: boolean;
  rv_type: string | null;
  total_paid: number;
  owns_rv_shelter: boolean;
  rv_amperage: number | null;
}

export default async function MemberPaymentsPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Get dues status from the binary paid/not-paid view (matches gate system)
  const { data: duesStatus } = (await (
    supabase as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (
            col: string,
            val: unknown,
          ) => {
            single: () => Promise<{ data: DuesStatusRow | null }>;
          };
        };
      };
    }
  )
    .from("member_dues_status")
    .select("has_paid_base_dues, has_paid_rv_dues, rv_type, total_paid, owns_rv_shelter, rv_amperage")
    .eq("user_id", user.id)
    .single()) as { data: DuesStatusRow | null };

  if (!duesStatus) redirect("/apply");

  const { data: payments } = await supabase
    .from("payments")
    .select("id, amount, payment_method, payment_status, payment_date")
    .eq("user_id", user.id)
    .order("payment_date", { ascending: false });

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Payments</h1>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Dues Status */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Dues Status</h2>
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
          </div>
        </div>

        {/* Payment History */}
        <PaymentHistory
          payments={(payments || []).map((p) => ({
            ...p,
            payment_method: p.payment_method ?? "unknown",
            payment_status: p.payment_status ?? "completed",
            payment_date: p.payment_date ?? new Date().toISOString(),
          }))}
        />
      </div>
    </div>
  );
}
