import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { duesSummary, memberDuesStatus } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveYear, getPlanningYear } from "@playa-os/portal-data/queries/active-year";
import {
  computeAttendanceSegments,
  computeEngagementFunnel,
} from "@playa-os/portal-data/queries/dues-attendance-segments";
import { DuesAttendanceStats } from "@playa-os/portal-ui/admin/dues-attendance-stats";
import { DuesEngagementFunnel } from "@playa-os/portal-ui/admin/dues-engagement-funnel";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import { UnpaidMembers } from "@playa-os/portal-ui/admin/unpaid-members";
import { Card, StatCard } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import { Caravan, DollarSign, HeartHandshake, Receipt } from "lucide-react";

import { sendBulkPaymentNudge, sendPaymentNudge } from "./actions";
import { sortDuesSummaryRows } from "./sort-dues-summary";

interface DuesMember {
  userId: string | null;
  name: string | null;
  email: string | null;
  memberStatus: string | null;
  hasPaidBaseDues: boolean | null;
  hasPaidRvDues: boolean | null;
  rvType: string | null;
  totalPaid: string | null;
  totalDonations: string | null;
  year: number | null;
  ownsRvShelter: boolean | null;
  rvAmperage: number | null;
  attendanceResponse: string | null;
}

interface DuesSummaryRow {
  year: number | null;
  duesType: string | null;
  displayName: string | null;
  tierPrice: string | null;
  memberCount: number | null;
  totalCollected: string | null;
  paymentCount: number | null;
}

export default async function AdminDuesPage() {
  // Finance role required for this page (sub-admin gate beyond the standard
  // admin entry).
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  // V2: admin entry context (also gives orgId for tenant-scoped queries).
  const { orgId } = await requireAdminContext();

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Dues</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  const memberDues: DuesMember[] = await dbAdmin
    .select()
    .from(memberDuesStatus)
    .where(and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, activeYear.year)))
    .orderBy(asc(memberDuesStatus.name));

  const duesSummaryRows: DuesSummaryRow[] = await dbAdmin
    .select()
    .from(duesSummary)
    .where(and(eq(duesSummary.year, activeYear.year), eq(duesSummary.orgId, orgId)));

  const members = memberDues || [];
  const summary = sortDuesSummaryRows(duesSummaryRows || []);

  const baseDuesStats = summary.find((s) => s.duesType === "base_dues");
  const rv30Stats = summary.find((s) => s.duesType === "rv_30amp");
  const rv50Stats = summary.find((s) => s.duesType === "rv_50amp");
  const donationStats = summary.find((s) => s.duesType === "donation");

  const totalCollected = summary.reduce((sum, s) => sum + Number(s.totalCollected || 0), 0);
  const totalMembers = members.length;
  const paidBaseDues = members.filter((m) => m.hasPaidBaseDues).length;
  const paidRvDues = members.filter((m) => m.hasPaidRvDues).length;

  const unpaidBase = members.filter((m) => !m.hasPaidBaseDues);
  const paidBase = members.filter((m) => m.hasPaidBaseDues);
  const rvMembers = members.filter((m) => m.hasPaidRvDues);
  const unpaidRv = members.filter((m) => m.ownsRvShelter && !m.hasPaidRvDues);
  const totalRvOwners = members.filter((m) => m.ownsRvShelter).length;
  const donors = members.filter((m) => Number(m.totalDonations ?? 0) > 0);

  // Attendance-segmented dues metrics + engagement funnel (PLA-792 Slice 1).
  const attendanceSegments = computeAttendanceSegments(members);
  const engagementFunnel = computeEngagementFunnel(members);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Camp Dues</h1>
          <p className="text-base-content/60">Track member dues payments from Givebutter ticket purchases</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard
          icon={DollarSign}
          label="Total Collected"
          value={`$${totalCollected.toLocaleString()}`}
          sub="All dues and donations"
          variant="success"
        />
        <StatCard
          icon={Receipt}
          label="Base Dues"
          value={`${paidBaseDues}/${totalMembers}`}
          sub={`$${Number(baseDuesStats?.totalCollected || 0).toLocaleString()} collected`}
          variant={paidBaseDues === totalMembers && totalMembers > 0 ? "success" : "default"}
        />
        <StatCard
          icon={Caravan}
          label="RV/Trailer Add-ons"
          value={`${paidRvDues}/${totalRvOwners}`}
          sub={`$${(Number(rv30Stats?.totalCollected || 0) + Number(rv50Stats?.totalCollected || 0)).toLocaleString()} collected`}
          variant={totalRvOwners === 0 ? "default" : paidRvDues === totalRvOwners ? "success" : "warning"}
        />
        <StatCard
          icon={HeartHandshake}
          label="Donations"
          value={`$${Number(donationStats?.totalCollected || 0).toLocaleString()}`}
          sub={`${donors.length} donating members`}
          variant={donors.length > 0 ? "success" : "default"}
        />
      </div>

      <DuesAttendanceStats segments={attendanceSegments} />

      <DuesEngagementFunnel funnel={engagementFunnel} />

      <Card title="Revenue by Dues Type" noPadding>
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
                <tr key={row.duesType}>
                  <td>{row.displayName || row.duesType?.replace(/_/g, " ") || "Unknown"}</td>
                  <td className="text-right">{row.tierPrice ? `$${Number(row.tierPrice).toLocaleString()}` : "—"}</td>
                  <td className="text-right">{row.memberCount}</td>
                  <td className="text-right">{row.paymentCount}</td>
                  <td className="text-right font-medium">${Number(row.totalCollected ?? 0).toLocaleString()}</td>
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
      </Card>

      <UnpaidMembers
        members={unpaidBase.map((m) => ({
          user_id: m.userId ?? "",
          name: m.name ?? "Unknown",
          email: m.email ?? "",
          member_status: m.memberStatus ?? "pending",
          total_paid: Number(m.totalPaid ?? 0),
          balance: 0,
        }))}
        actions={{
          sendNudge: sendPaymentNudge,
          sendBulkNudge: sendBulkPaymentNudge,
        }}
      />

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
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td>
                        <span className="badge badge-warning badge-sm">{member.rvAmperage ?? "?"} AMP</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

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
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td>
                        {member.hasPaidRvDues ? (
                          <span className="badge badge-info badge-sm">
                            {member.rvType?.replace(/_/g, " ") || "RV/Trailer"}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="text-right font-medium text-success">
                        ${Number(member.totalPaid ?? 0).toLocaleString()}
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

      {donors.length > 0 && (
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body">
            <h3 className="card-title text-base">
              Donations ({donors.length}) — ${Number(donationStats?.totalCollected || 0).toLocaleString()}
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
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td className="text-right font-medium text-success">
                        ${Number(member.totalDonations ?? 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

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
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name || "Unknown"}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td>
                        <span
                          className={`badge badge-sm ${member.rvType === "rv_50amp" ? "badge-warning" : "badge-info"}`}
                        >
                          {member.rvType === "rv_50amp" ? "50 AMP" : "30 AMP"}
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
