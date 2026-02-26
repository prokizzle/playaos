import { redirect } from "next/navigation";

import { UnpaidMembers } from "@/components/admin/unpaid-members";
import { hasAdminRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { sendBulkPaymentNudge, sendPaymentNudge } from "./actions";

// View types extracted from database.types.ts to avoid recursion depth issues
interface DuesMember {
  user_id: string | null;
  name: string | null;
  email: string | null;
  member_status: string | null;
  has_paid_base_dues: boolean | null;
  has_paid_rv_dues: boolean | null;
  rv_type: string | null;
  total_paid: number | null;
  total_donations: number | null;
  year: number | null;
  owns_rv_shelter: boolean | null;
  rv_amperage: number | null;
}

interface DuesSummaryRow {
  year: number | null;
  dues_type: string | null;
  display_name: string | null;
  tier_price: number | null;
  member_count: number | null;
  total_collected: number | null;
  payment_count: number | null;
}

export default async function AdminDuesPage() {
  // Finance role required for this page
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  // Use untyped client to avoid TypeScript recursion depth issues with complex views
  const supabase = (await createClient()) as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        order: (column: string) => Promise<{ data: DuesMember[] | null }>;
        eq: (column: string, value: number) => Promise<{ data: DuesSummaryRow[] | null }>;
      };
    };
  };

  // Get member dues status from the view
  const { data: memberDues } = await supabase.from("member_dues_status").select("*").order("name");

  // Get dues summary by type
  const { data: duesSummary } = await supabase.from("dues_summary").select("*").eq("year", new Date().getFullYear());

  const members = (memberDues as DuesMember[]) || [];
  const summary = (duesSummary as DuesSummaryRow[]) || [];

  // Calculate totals
  const baseDuesStats = summary.find((s) => s.dues_type === "base_dues");
  const rv30Stats = summary.find((s) => s.dues_type === "rv_30amp");
  const rv50Stats = summary.find((s) => s.dues_type === "rv_50amp");
  const donationStats = summary.find((s) => s.dues_type === "donation");

  const totalCollected = summary.reduce((sum, s) => sum + (s.total_collected || 0), 0);
  const totalMembers = members.length;
  const paidBaseDues = members.filter((m) => m.has_paid_base_dues).length;
  const paidRvDues = members.filter((m) => m.has_paid_rv_dues).length;

  // Separate members by dues status
  const unpaidBase = members.filter((m) => !m.has_paid_base_dues);
  const paidBase = members.filter((m) => m.has_paid_base_dues);
  const rvMembers = members.filter((m) => m.has_paid_rv_dues);
  const unpaidRv = members.filter((m) => m.owns_rv_shelter && !m.has_paid_rv_dues);
  const totalRvOwners = members.filter((m) => m.owns_rv_shelter).length;
  const donors = members.filter((m) => (m.total_donations ?? 0) > 0);

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Camp Dues</h1>
          <p className="text-base-content/60">Track member dues payments from Givebutter ticket purchases</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Total Collected</p>
            <p className="font-bold text-2xl text-success">${totalCollected.toLocaleString()}</p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Base Dues</p>
            <p className="font-bold text-2xl">
              {paidBaseDues}/{totalMembers}
            </p>
            <p className="text-base-content/60 text-xs">
              ${(baseDuesStats?.total_collected || 0).toLocaleString()} collected
            </p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">RV/Trailer Add-ons</p>
            <p className="font-bold text-2xl">
              {paidRvDues}/{totalRvOwners}
            </p>
            <p className="text-base-content/60 text-xs">
              ${((rv30Stats?.total_collected || 0) + (rv50Stats?.total_collected || 0)).toLocaleString()} collected
            </p>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Donations</p>
            <p className="font-bold text-2xl text-success">${(donationStats?.total_collected || 0).toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* Dues Breakdown by Type */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <h3 className="card-title text-base">Revenue by Dues Type</h3>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th className="text-right">Tier Price</th>
                  <th className="text-right">Members</th>
                  <th className="text-right">Payments</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((row) => (
                  <tr key={row.dues_type}>
                    <td>{row.display_name || row.dues_type?.replace(/_/g, " ") || "Unknown"}</td>
                    <td className="text-right">{row.tier_price ? `$${row.tier_price.toLocaleString()}` : "—"}</td>
                    <td className="text-right">{row.member_count}</td>
                    <td className="text-right">{row.payment_count}</td>
                    <td className="text-right font-medium">${(row.total_collected ?? 0).toLocaleString()}</td>
                  </tr>
                ))}
                {summary.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-base-content/60">
                      No dues payments recorded yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Unpaid Base Dues */}
      <UnpaidMembers
        members={unpaidBase.map((m) => ({
          user_id: m.user_id ?? "",
          name: m.name ?? "Unknown",
          email: m.email ?? "",
          member_status: m.member_status ?? "pending",
          total_paid: m.total_paid ?? 0,
          balance: 0,
        }))}
        actions={{
          sendNudge: sendPaymentNudge,
          sendBulkNudge: sendBulkPaymentNudge,
        }}
      />

      {/* Unpaid RV Dues */}
      {unpaidRv.length > 0 && (
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body">
            <h3 className="card-title text-base">Unpaid RV/Trailer Dues ({unpaidRv.length})</h3>
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Amperage</th>
                  </tr>
                </thead>
                <tbody>
                  {unpaidRv.map((member) => (
                    <tr key={member.user_id}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email}</td>
                      <td>
                        <span className="badge badge-warning badge-sm">{member.rv_amperage ?? "?"} AMP</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Paid Base Dues */}
      <div className="card border border-success/30 bg-success/10">
        <div className="card-body">
          <h3 className="card-title text-base">Paid Base Dues ({paidBase.length})</h3>
          {paidBase.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>RV/Trailer Add-on</th>
                    <th className="text-right">Total Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {paidBase.map((member) => (
                    <tr key={member.user_id}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email}</td>
                      <td>
                        {member.has_paid_rv_dues ? (
                          <span className="badge badge-info badge-sm">
                            {member.rv_type?.replace(/_/g, " ") || "RV/Trailer"}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="text-right font-medium text-success">
                        ${(member.total_paid ?? 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-base-content/60">No base dues payments yet</p>
          )}
        </div>
      </div>

      {/* Donations */}
      {donors.length > 0 && (
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body">
            <h3 className="card-title text-base">
              Donations ({donors.length}) — ${(donationStats?.total_collected || 0).toLocaleString()}
            </h3>
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th className="text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {donors.map((member) => (
                    <tr key={member.user_id}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email}</td>
                      <td className="text-right font-medium text-success">
                        ${(member.total_donations ?? 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* RV Add-ons */}
      <div className="card border border-info/30 bg-info/10">
        <div className="card-body">
          <h3 className="card-title text-base">RV/Trailer Add-ons ({rvMembers.length})</h3>
          {rvMembers.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Type</th>
                  </tr>
                </thead>
                <tbody>
                  {rvMembers.map((member) => (
                    <tr key={member.user_id}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email}</td>
                      <td>
                        <span
                          className={`badge badge-sm ${member.rv_type === "rv_50amp" ? "badge-warning" : "badge-info"}`}
                        >
                          {member.rv_type === "rv_50amp" ? "50 AMP" : "30 AMP"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-base-content/60">No RV/Trailer add-ons yet</p>
          )}
        </div>
      </div>
    </div>
  );
}
