import { redirect } from "next/navigation";

import { DuesSummaryTable } from "@/components/admin/dues-summary-table";
import { PageHeader } from "@/components/page-header";
import { hasAdminRole } from "@/lib/auth/roles";
import { isBaseDuesType } from "@/lib/payments/utils";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { getDuesTypePayors, sendBulkPaymentNudge, sendPaymentNudge } from "./actions";
import { DuesTabs } from "./dues-tabs";

export default async function AdminDuesPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Dues reads through the facade (PLA-1189). `member_dues_status` is
  // active-year by construction; the summary is pinned to the current calendar
  // year, as before.
  const playaos = getPlayaos(memberToken);
  const [members, summary] = await Promise.all([
    playaos.dues.listStatus(),
    playaos.dues.listSummary({ year: new Date().getFullYear() }),
  ]);

  // Calculate summary stats
  const baseDuesCollected = summary
    .filter((s) => isBaseDuesType(s.dues_type))
    .reduce((sum, s) => sum + (s.total_collected || 0), 0);
  const rv30Stats = summary.find((s) => s.dues_type === "rv_30amp");
  const rv50Stats = summary.find((s) => s.dues_type === "rv_50amp");
  const donationStats = summary.find((s) => s.dues_type === "donation");

  const totalCollected = summary.reduce((sum, s) => sum + (s.total_collected || 0), 0);
  const _totalMembers = members.length;
  const confirmedAttending = members.filter((m) => m.attendance_response === "attending").length;
  const paidAttending = members.filter((m) => m.attendance_response === "attending" && m.has_paid_base_dues).length;
  const undecidedCount = members.filter(
    (m) => m.attendance_response === "undecided" || m.attendance_response === null,
  ).length;
  const notAttendingCount = members.filter((m) => m.attendance_response === "not_attending").length;
  const _paidBaseDues = members.filter((m) => m.has_paid_base_dues).length;
  const paidRvDues = members.filter((m) => m.has_paid_rv_dues).length;
  const totalRvOwners = members.filter((m) => m.owns_rv_shelter).length;

  // Normalize members for the client component
  const normalizedMembers = members.map((m) => ({
    user_id: m.user_id ?? "",
    name: m.name ?? "Unknown",
    email: m.email ?? null,
    member_status: m.member_status ?? "pending",
    has_paid_base_dues: m.has_paid_base_dues ?? false,
    has_paid_rv_dues: m.has_paid_rv_dues ?? false,
    rv_type: m.rv_type,
    total_paid: m.total_paid ?? 0,
    total_donations: m.total_donations ?? 0,
    owns_rv_shelter: m.owns_rv_shelter ?? false,
    rv_amperage: m.rv_amperage,
    attendance_response: m.attendance_response ?? null,
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Camp Dues" subtitle="Track member dues payments from Givebutter ticket purchases" />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Total Collected</p>
            <p className="font-bold text-2xl text-success">${totalCollected.toLocaleString()}</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Base Dues</p>
            <p className="font-bold text-2xl">
              {paidAttending}/{confirmedAttending}
            </p>
            <p className="text-base-content/60 text-xs">
              {confirmedAttending > 0 ? `$${baseDuesCollected.toLocaleString()} collected` : "No confirmed attendees"}
            </p>
            {(undecidedCount > 0 || notAttendingCount > 0) && (
              <p className="text-base-content/40 text-xs">
                {undecidedCount > 0 && `${undecidedCount} undecided`}
                {undecidedCount > 0 && notAttendingCount > 0 && " · "}
                {notAttendingCount > 0 && `${notAttendingCount} not attending`}
              </p>
            )}
          </div>
        </div>
        <div className="card bg-base-100 shadow">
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
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <p className="text-base-content/60 text-sm">Donations</p>
            <p className="font-bold text-2xl text-success">${(donationStats?.total_collected || 0).toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* Revenue Breakdown */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h3 className="card-title text-base">Revenue by Dues Type</h3>
          <p className="text-base-content/50 text-xs">Click a row to see who paid</p>
          <DuesSummaryTable
            summary={summary}
            year={new Date().getFullYear()}
            actions={{ fetchPayors: getDuesTypePayors }}
          />
        </div>
      </div>

      {/* Tabbed Member Lists */}
      <DuesTabs
        members={normalizedMembers}
        actions={{ sendNudge: sendPaymentNudge, sendBulkNudge: sendBulkPaymentNudge }}
      />
    </div>
  );
}
