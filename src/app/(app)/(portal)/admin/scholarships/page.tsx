import { redirect } from "next/navigation";

import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { SectionCard } from "@/components/ui/section-card";
import { requireAdminContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { db } from "@/lib/drizzle";
import { duesPayments, profiles, scholarships } from "@/lib/drizzle/schema/schema";
import { getActiveYear } from "@/lib/queries/active-year";

import {
  createScholarshipFromForm,
  deleteScholarshipFromForm,
  markScholarshipExpired,
  markScholarshipUsed,
} from "./actions";

export default async function AdminScholarshipsPage() {
  // Finance role required for scholarship management
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  // V2: admin context. `hasAdminRole("finance")` above already touches the
  // profiles table via requireOrgContext; this call gives us a typed orgId
  // for the queries below. TODO: thread the resolved context through
  // hasAdminRole(ctx, role) in a future refactor to fully eliminate the
  // duplicate auth lookup.
  const { orgId } = await requireAdminContext();

  // V3: year from camp active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Scholarships</h1>
        <SectionCard>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable scholarships.</p>
        </SectionCard>
      </div>
    );
  }
  const year = activeYear.year;

  // Get all scholarships for the current year with member info using db.select to avoid TypeScript recursion
  const scholarshipProfiles = alias(profiles, "scholarship_profiles");
  const scholarshipRows = await db
    .select({
      id: scholarships.id,
      promoCode: scholarships.promoCode,
      discountAmount: scholarships.discountAmount,
      reason: scholarships.reason,
      status: scholarships.status,
      usedAt: scholarships.usedAt,
      createdAt: scholarships.createdAt,
      profileId: scholarshipProfiles.id,
      profileName: scholarshipProfiles.name,
      profileEmail: scholarshipProfiles.email,
    })
    .from(scholarships)
    // V1: scope JOIN by orgId so cross-tenant userId collisions can't
    // surface another org's profile.
    .leftJoin(
      scholarshipProfiles,
      and(eq(scholarships.userId, scholarshipProfiles.id), eq(scholarshipProfiles.orgId, orgId)),
    )
    .where(and(eq(scholarships.year, year), eq(scholarships.orgId, orgId)))
    .orderBy(desc(scholarships.createdAt));

  // Get members for the dropdown (approved/active members)
  const memberRows = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(and(inArray(profiles.status, ["approved", "active"]), eq(profiles.orgId, orgId)))
    .orderBy(asc(profiles.name));

  // Filter out members who already have a scholarship this year
  const membersWithScholarship = new Set(scholarshipRows.map((s) => s.profileId).filter(Boolean));
  const availableMembers = memberRows.filter((m) => !membersWithScholarship.has(m.id));

  // Get discounts applied from dues_payments (where discount > 0) using db.select
  const discountProfiles = alias(profiles, "discount_profiles");
  const discountsApplied = await db
    .select({
      id: duesPayments.id,
      description: duesPayments.description,
      discount: duesPayments.discount,
      createdAt: duesPayments.createdAt,
      profileName: discountProfiles.name,
      profileEmail: discountProfiles.email,
    })
    .from(duesPayments)
    // V1: same JOIN-side orgId scoping as the scholarships query above.
    .leftJoin(discountProfiles, and(eq(duesPayments.userId, discountProfiles.id), eq(discountProfiles.orgId, orgId)))
    .where(and(eq(duesPayments.year, year), eq(duesPayments.orgId, orgId), gt(duesPayments.discount, "0")))
    .orderBy(desc(duesPayments.createdAt));

  // Calculate stats
  const stats = {
    totalAssigned: scholarshipRows.filter((s) => s.status === "assigned").length,
    totalUsed: scholarshipRows.filter((s) => s.status === "used").length,
    totalExpired: scholarshipRows.filter((s) => s.status === "expired").length,
    totalAmount: scholarshipRows.reduce((sum, s) => sum + Number(s.discountAmount), 0),
    usedAmount: scholarshipRows
      .filter((s) => s.status === "used")
      .reduce((sum, s) => sum + Number(s.discountAmount), 0),
  };

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Scholarships</h1>
          <p className="text-base-content/60">Manage Givebutter promo code discounts for members</p>
        </div>
      </div>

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
      <SectionCard title="Assign Scholarship">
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
            <button type="submit" className="btn btn-primary">
              Assign Scholarship
            </button>
          </div>
        </form>
      </SectionCard>

      {/* Scholarships Table */}
      <SectionCard title={`Scholarships (${year})`} noPadding>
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
                              <button type="submit" className="btn btn-ghost btn-xs">
                                Mark Used
                              </button>
                            </form>
                            <form action={markScholarshipExpired.bind(null, scholarship.id)}>
                              <button type="submit" className="btn btn-ghost btn-xs text-warning">
                                Expire
                              </button>
                            </form>
                          </>
                        )}
                        <form action={deleteScholarshipFromForm.bind(null, scholarship.id)}>
                          <button type="submit" className="btn btn-ghost btn-xs text-error">
                            Delete
                          </button>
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
      </SectionCard>

      {/* Discounts Applied Table */}
      <SectionCard title={`Discounts Applied (${year})`} noPadding>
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
              {discountsApplied.map((discount) => {
                return (
                  <tr key={discount.id}>
                    <td className="font-medium">{discount.profileName || discount.profileEmail || "Unknown"}</td>
                    <td>{discount.description}</td>
                    <td className="font-medium text-success">${Number(discount.discount).toFixed(2)}</td>
                    <td className="text-base-content/60 text-sm">
                      {discount.createdAt ? new Date(discount.createdAt).toLocaleDateString() : "-"}
                    </td>
                  </tr>
                );
              })}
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
      </SectionCard>
    </div>
  );
}
