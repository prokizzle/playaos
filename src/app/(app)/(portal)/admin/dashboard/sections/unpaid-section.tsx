import { and, eq } from "drizzle-orm";

import { UnpaidMembers } from "@/components/admin/unpaid-members";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { memberDuesStatus } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getActiveYear } from "@/lib/queries/active-year";

import { sendBulkPaymentNudge, sendPaymentNudge } from "../../dues/actions";

export async function UnpaidSection() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const currentYear = activeYear?.year ?? new Date().getFullYear();

    const unpaidMembers = await db
      .select({
        userId: memberDuesStatus.userId,
        name: memberDuesStatus.name,
        email: memberDuesStatus.email,
        memberStatus: memberDuesStatus.memberStatus,
        totalPaid: memberDuesStatus.totalPaid,
      })
      .from(memberDuesStatus)
      .where(
        and(
          eq(memberDuesStatus.hasPaidBaseDues, false),
          eq(memberDuesStatus.orgId, orgId),
          eq(memberDuesStatus.year, currentYear),
        ),
      );

    if (unpaidMembers.length === 0) return null;

    return (
      <UnpaidMembers
        members={unpaidMembers.map((m) => ({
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
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.unpaid" });
    return null;
  }
}
