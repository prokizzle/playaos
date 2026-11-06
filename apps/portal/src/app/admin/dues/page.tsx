import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, duesSummary, memberDuesStatus, payments, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveYear, getPlanningYear } from "@playa-os/portal-data/queries/active-year";
import {
  computeAttendanceSegments,
  computeEngagementFunnel,
} from "@playa-os/portal-data/queries/dues-attendance-segments";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import { and, asc, eq, isNull } from "drizzle-orm";

import { requireEventFeature } from "@/lib/event-features";

import { sendBulkPaymentNudge, sendPaymentNudge } from "./actions";
import { DuesPageTabs } from "./dues-page-tabs";
import { groupMembersByDuesType } from "./group-members-by-dues-type";
import { sortDuesSummaryRows } from "./sort-dues-summary";

export default async function AdminDuesPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireAdminContext();
  await requireEventFeature("DuesPayments", "admin");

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

  const [memberDues, duesSummaryRows, paymentMemberRows] = await Promise.all([
    dbAdmin
      .select()
      .from(memberDuesStatus)
      .where(and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, activeYear.year)))
      .orderBy(asc(memberDuesStatus.name)),
    dbAdmin
      .select()
      .from(duesSummary)
      .where(and(eq(duesSummary.year, activeYear.year), eq(duesSummary.orgId, orgId))),
    dbAdmin
      .select({
        duesType: duesPayments.duesType,
        userId: duesPayments.userId,
        name: profiles.name,
        email: profiles.email,
        total: duesPayments.total,
      })
      .from(duesPayments)
      .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, orgId)))
      .leftJoin(profiles, and(eq(profiles.id, duesPayments.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(duesPayments.orgId, orgId),
          eq(duesPayments.year, activeYear.year),
          eq(duesPayments.refunded, false),
          eq(payments.paymentStatus, "succeeded"),
          isNull(payments.refundedAt),
        ),
      ),
  ]);

  const members = memberDues || [];
  const summary = sortDuesSummaryRows(duesSummaryRows || []);
  const membersByDuesType = groupMembersByDuesType(paymentMemberRows);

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

      <DuesPageTabs
        totalCollected={totalCollected}
        paidBaseDues={paidBaseDues}
        totalMembers={totalMembers}
        baseCollected={Number(baseDuesStats?.totalCollected || 0)}
        paidRvDues={paidRvDues}
        totalRvOwners={totalRvOwners}
        rvCollected={Number(rv30Stats?.totalCollected || 0) + Number(rv50Stats?.totalCollected || 0)}
        donationCollected={Number(donationStats?.totalCollected || 0)}
        donorCount={donors.length}
        attendanceSegments={attendanceSegments}
        engagementFunnel={engagementFunnel}
        summary={summary}
        membersByDuesType={membersByDuesType}
        unpaidBase={unpaidBase.map((m) => ({
          user_id: m.userId ?? "",
          name: m.name ?? "Unknown",
          email: m.email,
          member_status: m.memberStatus ?? "pending",
          total_paid: Number(m.totalPaid ?? 0),
          balance: 0,
        }))}
        unpaidRv={unpaidRv.map((m) => ({
          userId: m.userId ?? "",
          name: m.name ?? "Unknown",
          email: m.email,
          rvAmperage: m.rvAmperage,
        }))}
        paidBase={paidBase.map((m) => ({
          userId: m.userId ?? "",
          name: m.name ?? "Unknown",
          email: m.email,
          hasPaidRvDues: Boolean(m.hasPaidRvDues),
          rvType: m.rvType,
          totalPaid: Number(m.totalPaid ?? 0),
        }))}
        donors={donors.map((m) => ({
          userId: m.userId ?? "",
          name: m.name ?? "Unknown",
          email: m.email,
          totalDonations: Number(m.totalDonations ?? 0),
        }))}
        rvMembers={rvMembers.map((m) => ({
          userId: m.userId ?? "",
          name: m.name ?? "Unknown",
          email: m.email,
          rvType: m.rvType,
        }))}
        actions={{
          sendNudge: sendPaymentNudge,
          sendBulkNudge: sendBulkPaymentNudge,
        }}
      />
    </div>
  );
}
