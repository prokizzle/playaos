import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import {
  createScholarshipFromForm,
  deleteScholarshipFromForm,
  markScholarshipExpired,
  markScholarshipUsed,
} from "./actions";

// Interface for scholarship with profile (until migration is applied and types regenerated)
interface ScholarshipWithProfile {
  id: string;
  promo_code: string;
  discount_amount: number;
  discount_code_id: string | null;
  reason: string | null;
  status: "assigned" | "used" | "expired";
  year: number;
  used_at: string | null;
  created_at: string;
  profile: { id: string; name: string | null; email: string } | null;
}

export default async function AdminScholarshipsPage() {
  // Finance role required for scholarship management
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  // Use untyped client to avoid TypeScript recursion depth issues with new tables
  const supabase = (await createClient()) as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        eq: (
          col: string,
          val: unknown,
        ) => {
          order: (col: string, opts: { ascending: boolean }) => Promise<{ data: ScholarshipWithProfile[] | null }>;
        };
        in: (
          col: string,
          vals: unknown[],
        ) => {
          order: (col: string) => Promise<{ data: { id: string; name: string | null; email: string }[] | null }>;
        };
        gt: (
          col: string,
          val: number,
        ) => {
          eq: (
            col: string,
            val: number,
          ) => {
            order: (
              col: string,
              opts: { ascending: boolean },
            ) => Promise<{
              data:
                | {
                    id: string;
                    discount: number;
                    description: string;
                    created_at: string;
                    profile: { id: string; name: string | null; email: string } | null;
                  }[]
                | null;
            }>;
          };
        };
      };
    };
  };
  const year = new Date().getFullYear();

  // Get all scholarships for the current year with member info
  const { data: scholarships } = await supabase
    .from("scholarships")
    .select(`
      id,
      promo_code,
      discount_amount,
      discount_code_id,
      reason,
      status,
      year,
      used_at,
      created_at,
      profile:profiles!scholarships_user_id_fkey(id, name, email)
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  // Get members for the dropdown (approved/active members without a scholarship this year)
  const { data: members } = await supabase
    .from("profiles")
    .select("id, name, email")
    .in("status", ["approved", "active"])
    .order("name");

  // Filter out members who already have a scholarship this year
  const membersWithScholarship = new Set(
    scholarships?.map((s) => (s.profile as { id: string } | null)?.id).filter(Boolean),
  );
  const availableMembers = members?.filter((m) => !membersWithScholarship.has(m.id)) || [];

  // Get discounts applied from dues_payments (where discount > 0)
  const { data: discountsApplied } = await supabase
    .from("dues_payments")
    .select(`
      id,
      discount,
      description,
      created_at,
      profile:profiles!dues_payments_user_id_fkey(id, name, email)
    `)
    .gt("discount", 0)
    .eq("year", year)
    .order("created_at", { ascending: false });

  // Calculate stats
  const stats = {
    totalAssigned: scholarships?.filter((s) => s.status === "assigned").length || 0,
    totalUsed: scholarships?.filter((s) => s.status === "used").length || 0,
    totalExpired: scholarships?.filter((s) => s.status === "expired").length || 0,
    totalAmount: scholarships?.reduce((sum, s) => sum + Number(s.discount_amount), 0) || 0,
    usedAmount:
      scholarships?.filter((s) => s.status === "used").reduce((sum, s) => sum + Number(s.discount_amount), 0) || 0,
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
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Assigned</p>
            <p className="font-bold text-2xl text-info">{stats.totalAssigned}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Used</p>
            <p className="font-bold text-2xl text-success">{stats.totalUsed}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Expired</p>
            <p className="font-bold text-2xl text-warning">{stats.totalExpired}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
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
              <select id="user_id" name="user_id" required className="select select-bordered w-full">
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
                className="input input-bordered w-full font-mono uppercase"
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
                className="input input-bordered w-full"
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
                className="input input-bordered w-full"
              />
            </fieldset>
            <div className="flex items-end md:col-span-5">
              <button type="submit" className="btn btn-primary">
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
                  <th>Amount</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {scholarships?.map((scholarship) => {
                  const profile = scholarship.profile as { id: string; name: string | null; email: string } | null;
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
