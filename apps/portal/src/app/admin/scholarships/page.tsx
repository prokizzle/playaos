import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button, Card } from "@playaos/ui-kit";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { financeScopeActor } from "@/lib/finance-event-scope";
import { toPaymentScope } from "@/lib/finance-payments-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import {
  createScholarshipFromForm,
  deleteScholarshipFromForm,
  markScholarshipExpired,
  markScholarshipUsed,
  reactivateScholarship,
  refreshScholarshipsFromGivebutter,
} from "./actions";
import { loadAdminScholarshipsData } from "./page-data";
import { RefreshFromGivebutterButton } from "./refresh-from-givebutter-button";

export default async function AdminScholarshipsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  // Finance sub-role required (the admin layout already gates admin/super
  // access; this narrows further to finance).
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  // V2: admin context. `hasAdminRole("finance")` above already touches the
  // profiles table via requireOrgContext; this call gives us a typed orgId
  // for the queries below.
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  const scope = await getRequestEventScope(financeScopeActor({ orgId, profileId, role }, hasFinance), "manage");
  // Scholarships are dues discounts: gate on the scope's own DuesPayments, the writer's check.
  await requireEventFeatureInScope("DuesPayments", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Scholarships</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/scholarships" feature="scholarships" />
      </div>
    );
  }
  const { year } = scope;
  const scopeToken = eventScopeToken(scope);

  const { error: actionError } = await searchParams;

  const {
    scholarshipRows,
    availableMembers,
    discountsApplied,
    stats,
    usersWithSucceededPayment,
    paymentLookupErrorMessage,
  } = await loadAdminScholarshipsData(orgId, toPaymentScope(scope));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Scholarships</h1>
          <p className="text-base-content/60">Manage Givebutter promo code discounts for members</p>
        </div>
        <RefreshFromGivebutterButton action={refreshScholarshipsFromGivebutter} />
      </div>

      {actionError && (
        <div role="alert" className="alert alert-warning">
          <span>{actionError}</span>
        </div>
      )}

      {paymentLookupErrorMessage && (
        <div role="alert" className="alert alert-error">
          <span>{paymentLookupErrorMessage}</span>
        </div>
      )}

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

      <Card title="Assign Scholarship">
        {/* Keyed by scope: switching events remounts the form, so a draft never lands on another event. */}
        <form
          key={scopeToken}
          action={createScholarshipFromForm.bind(null, scopeToken)}
          className="grid gap-4 md:grid-cols-5"
        >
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
              placeholder={`SCHOLAR${year}`}
              required
              className="input input-bordered w-full bg-base-200 font-mono uppercase"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="discount_amount">
              Amount ($)
            </label>
            <input
              id="discount_amount"
              name="discount_amount"
              type="number"
              step="0.01"
              min="0"
              placeholder="100.00"
              required
              className="input input-bordered w-full bg-base-200"
            />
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
            <Button variant="primary" type="submit">
              Assign Scholarship
            </Button>
          </div>
        </form>
      </Card>

      <Card title={`Scholarships (${year})`} noPadding>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Promo Code</th>
                <th>Amount</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {scholarshipRows.map((scholarship) => {
                // Disable "Mark Used" when the recipient has no succeeded payment yet — but
                // only when the lookup actually succeeded. If it degraded, the banner above
                // explains it and we leave the button enabled rather than blocking everyone.
                const canMarkUsed =
                  paymentLookupErrorMessage !== null ||
                  (scholarship.userId !== null && usersWithSucceededPayment.has(scholarship.userId));
                return (
                  <tr key={scholarship.id}>
                    <td className="font-medium">{scholarship.profileName || scholarship.profileEmail || "Unknown"}</td>
                    <td className="font-mono">{scholarship.promoCode}</td>
                    <td>${Number(scholarship.discountAmount).toFixed(2)}</td>
                    <td className="max-w-xs truncate">{scholarship.reason || "-"}</td>
                    <td>
                      <span
                        className={`badge badge-sm ${
                          scholarship.status === "used"
                            ? "badge-success"
                            : scholarship.status === "expired"
                              ? "badge-warning"
                              : "badge-info"
                        } whitespace-nowrap`}
                      >
                        {scholarship.status}
                      </span>
                      {scholarship.usedAt && (
                        <span className="ml-2 text-base-content/60 text-xs">
                          {new Date(scholarship.usedAt).toLocaleDateString()}
                        </span>
                      )}
                    </td>
                    <td className="text-base-content/60 text-sm">
                      {scholarship.createdAt ? new Date(scholarship.createdAt).toLocaleDateString() : "-"}
                    </td>
                    <td>
                      <div className="flex gap-2">
                        {scholarship.status === "assigned" && (
                          <>
                            <form action={markScholarshipUsed.bind(null, scholarship.id)}>
                              <Button
                                variant="ghost"
                                size="xs"
                                type="submit"
                                disabled={!canMarkUsed}
                                title={
                                  canMarkUsed
                                    ? undefined
                                    : "Member has no succeeded payment yet — wait for the Givebutter payment to be recorded."
                                }
                              >
                                Mark Used
                              </Button>
                            </form>
                            <form action={markScholarshipExpired.bind(null, scholarship.id)}>
                              <Button variant="ghost" size="xs" className="text-warning" type="submit">
                                Expire
                              </Button>
                            </form>
                          </>
                        )}
                        {scholarship.status === "expired" && (
                          <form action={reactivateScholarship.bind(null, scholarship.id)}>
                            <Button variant="ghost" size="xs" className="text-info" type="submit">
                              Reactivate
                            </Button>
                          </form>
                        )}
                        <form action={deleteScholarshipFromForm.bind(null, scholarship.id)}>
                          <Button variant="ghost" size="xs" className="text-error" type="submit">
                            Delete
                          </Button>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {scholarshipRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-base-content/60">
                    No scholarships assigned yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`Discounts Applied (${year})`} noPadding>
        <p className="px-6 py-3 text-base-content/60 text-sm">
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
              {discountsApplied.map((discount) => (
                <tr key={discount.id}>
                  <td className="font-medium">{discount.profileName || discount.profileEmail || "Unknown"}</td>
                  <td>{discount.description}</td>
                  <td className="font-medium text-success">${Number(discount.discount).toFixed(2)}</td>
                  <td className="text-base-content/60 text-sm">
                    {discount.createdAt ? new Date(discount.createdAt).toLocaleDateString() : "-"}
                  </td>
                </tr>
              ))}
              {discountsApplied.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center text-base-content/60">
                    No discounts applied yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
