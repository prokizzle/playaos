import { redirect } from "next/navigation";

import { MaintenanceBanner } from "@/components/maintenance-banner";
import { PageHeader } from "@/components/page-header";
import { hasAdminRole } from "@/lib/auth/roles";
import { logError } from "@/lib/errors/logger";
import { isScholarshipsInMaintenanceMode } from "@/lib/maintenance-mode";
import { NO_SUCCEEDED_PAYMENT_MESSAGE } from "@/lib/payments/succeeded-payments";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
import { resolveBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/server";

import {
  createScholarshipFromForm,
  deleteScholarshipFromForm,
  markScholarshipExpired,
  markScholarshipUsed,
  refreshScholarshipFromGivebutter,
} from "./actions";
import { loadAdminScholarshipsData, type UntypedScholarshipsClient } from "./page-data";
import { RefreshScholarshipButton } from "./refresh-button";

interface AdminScholarshipsPageProps {
  searchParams: Promise<{ error?: string }>;
}

async function loadScholarshipsPage() {
  if (resolveBackend("scholarships") === "playaos") return (await requirePlayaosFinance()).scholarships.page();
  const typedClient = await createClient();
  const year = new Date().getFullYear();
  return {
    ...(await loadAdminScholarshipsData(typedClient, typedClient as unknown as UntypedScholarshipsClient, year)),
    year,
  };
}

export default async function AdminScholarshipsPage({ searchParams }: AdminScholarshipsPageProps) {
  // Finance role required for scholarship management
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { error: errorMessage } = await searchParams;

  const data = await loadScholarshipsPage();
  const year = data.year;
  const loaderErrors: Array<[unknown, string]> = [
    [data.paymentLookupError, "AdminScholarshipsPage.usersWithSucceededPayment"],
    [data.errors.scholarships, "AdminScholarshipsPage.scholarships"],
    [data.errors.members, "AdminScholarshipsPage.members"],
    [data.errors.discounts, "AdminScholarshipsPage.discounts"],
  ];
  for (const [err, action] of loaderErrors) {
    if (err) logError(err, { action });
  }
  const maintenanceMode = isScholarshipsInMaintenanceMode();
  const {
    scholarships,
    availableMembers,
    usersWithSucceededPayment,
    paymentLookupErrorMessage,
    discountsApplied,
    stats,
  } = data;

  return (
    <div className="space-y-6">
      {maintenanceMode && (
        <MaintenanceBanner message="Scholarships are temporarily read-only for migration. New scholarships, edits, and deletes are paused. Try again in a few minutes." />
      )}

      <PageHeader title="Scholarships" subtitle="Manage Givebutter promo code discounts for members" />

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          <span>{errorMessage}</span>
        </div>
      )}

      {paymentLookupErrorMessage && (
        <div className="alert alert-warning" role="alert">
          <span>{paymentLookupErrorMessage}</span>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Assigned</p>
            <p className="font-bold text-2xl text-info">{stats.totalAssigned}</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Used</p>
            <p className="font-bold text-2xl text-success">{stats.totalUsed}</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Expired</p>
            <p className="font-bold text-2xl text-warning">{stats.totalExpired}</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Total Value</p>
            <p className="font-bold text-2xl">${stats.totalAmount.toLocaleString()}</p>
            <p className="text-base-content/60 text-xs">${stats.usedAmount.toLocaleString()} used</p>
          </div>
        </div>
      </div>

      {/* Assign Scholarship Form */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Assign Scholarship</h2>
          <form action={createScholarshipFromForm} className="grid gap-4 md:grid-cols-5">
            <fieldset className="fieldset md:col-span-2">
              <label className="fieldset-legend" htmlFor="user_id">
                Member
              </label>
              <select id="user_id" name="user_id" required className="select select-bordered w-full bg-base-200">
                <option value="">Select a member...</option>
                {availableMembers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name || member.email}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="promo_code">
                Promo Code
              </label>
              <input
                id="promo_code"
                name="promo_code"
                placeholder={`SCHOLAR${new Date().getFullYear()}`}
                required
                className="input input-bordered w-full bg-base-200 font-mono uppercase"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="discount_amount">
                Discount Amount ($)
              </label>
              <input
                id="discount_amount"
                name="discount_amount"
                type="number"
                step="0.01"
                min="0"
                placeholder="400.00"
                required
                className="input input-bordered w-full bg-base-200"
              />
              <p className="mt-1 text-base-content/50 text-xs">
                Amount off base dues. Must match the code value in Givebutter.
              </p>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="reason">
                Reason
              </label>
              <input
                id="reason"
                name="reason"
                placeholder="Financial hardship"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <div className="flex items-end md:col-span-5">
              <button type="submit" className="btn btn-primary" disabled={maintenanceMode}>
                Assign Scholarship
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Scholarships Table */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Scholarships ({year})</h2>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Promo Code</th>
                  <th>Discount</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {scholarships?.map((scholarship) => {
                  const profile = scholarship.profile as { id: string; name: string | null; email: string } | null;
                  const canMarkUsed = usersWithSucceededPayment.has(scholarship.user_id);
                  return (
                    <tr key={scholarship.id}>
                      <td className="font-medium">{profile?.name || profile?.email || "Unknown"}</td>
                      <td className="font-mono">{scholarship.promo_code}</td>
                      <td>${Number(scholarship.discount_amount).toFixed(2)}</td>
                      <td className="max-w-xs truncate">{scholarship.reason || "-"}</td>
                      <td>
                        <span
                          className={`badge badge-sm ${
                            scholarship.status === "used"
                              ? "badge-success"
                              : scholarship.status === "expired"
                                ? "badge-warning"
                                : "badge-info"
                          }`}
                        >
                          {scholarship.status}
                        </span>
                        {scholarship.used_at && (
                          <span className="ml-2 text-base-content/60 text-xs">
                            {new Date(scholarship.used_at).toLocaleDateString()}
                          </span>
                        )}
                      </td>
                      <td className="text-base-content/60 text-sm">
                        {new Date(scholarship.created_at).toLocaleDateString()}
                      </td>
                      <td>
                        <div className="flex gap-2">
                          <RefreshScholarshipButton
                            scholarshipId={scholarship.id}
                            action={refreshScholarshipFromGivebutter}
                            disabled={maintenanceMode}
                          />
                          {scholarship.status === "assigned" && (
                            <>
                              <form
                                action={markScholarshipUsed.bind(null, scholarship.id)}
                                className="flex flex-col items-start gap-0.5"
                              >
                                <button
                                  type="submit"
                                  className="btn btn-ghost btn-xs"
                                  disabled={!canMarkUsed || maintenanceMode}
                                  aria-describedby={
                                    canMarkUsed || paymentLookupErrorMessage
                                      ? undefined
                                      : `mark-used-help-${scholarship.id}`
                                  }
                                >
                                  Mark Used
                                </button>
                                {/* In the degraded state (paymentLookupErrorMessage set) every row
                                    shows canMarkUsed=false because the lookup couldn't run. The
                                    page-level warning banner is the source of truth then; showing
                                    "no succeeded payment yet" here would be wrong (the real reason
                                    is "we couldn't verify"). Hide the per-row hint in that case. */}
                                {!canMarkUsed && !paymentLookupErrorMessage && (
                                  <span
                                    id={`mark-used-help-${scholarship.id}`}
                                    className="max-w-[10rem] text-[11px] text-base-content/50 leading-tight"
                                  >
                                    {NO_SUCCEEDED_PAYMENT_MESSAGE}
                                  </span>
                                )}
                              </form>
                              <form action={markScholarshipExpired.bind(null, scholarship.id)}>
                                <button
                                  type="submit"
                                  className="btn btn-ghost btn-xs text-warning"
                                  disabled={maintenanceMode}
                                >
                                  Expire
                                </button>
                              </form>
                            </>
                          )}
                          <form action={deleteScholarshipFromForm.bind(null, scholarship.id)}>
                            <button
                              type="submit"
                              className="btn btn-ghost btn-xs text-error"
                              disabled={maintenanceMode}
                            >
                              Delete
                            </button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {(!scholarships || scholarships.length === 0) && (
                  <tr>
                    <td colSpan={7} className="text-center text-base-content/60">
                      No scholarships assigned yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Discounts Applied Table */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Discounts Applied ({year})</h2>
          <p className="text-base-content/60 text-sm">
            Discounts recorded from Givebutter payments (from dues_payments where discount &gt; 0)
          </p>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Description</th>
                  <th>Discount</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {discountsApplied?.map((discount) => {
                  const profile = discount.profile as { id: string; name: string | null; email: string } | null;
                  return (
                    <tr key={discount.id}>
                      <td className="font-medium">{profile?.name || profile?.email || "Unknown"}</td>
                      <td>{discount.description}</td>
                      <td className="font-medium text-success">${Number(discount.discount).toFixed(2)}</td>
                      <td className="text-base-content/60 text-sm">
                        {new Date(discount.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })}
                {(!discountsApplied || discountsApplied.length === 0) && (
                  <tr>
                    <td colSpan={4} className="text-center text-base-content/60">
                      No discounts applied yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
