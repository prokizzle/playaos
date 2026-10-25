import "server-only";
import type { DuesStatus, MemberPaymentsOverview } from "@playaos/api-client";
import type { MemberDuesSummaryData, MemberDuesPaymentStatus } from "@playaos/ui";
import { getMyDues } from "./member";
import { readMemberCampYear, type BrcMemberContext } from "./member-context";

export function duesAmount(value: string | null): number | null {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}
export function projectMemberDues(rows: DuesStatus[], overview: MemberPaymentsOverview, year: number) {
  const statuses: readonly string[] = ["paid", "partial", "unpaid", "pending"];
  const items: MemberDuesSummaryData["items"] = rows.map((row, index) => ({
    id: `dues-${index}`,
    label: rows.length === 1 ? "Camp dues" : `Camp dues ${index + 1}`,
    status: statuses.includes(row.paymentStatus ?? "") ? (row.paymentStatus as MemberDuesPaymentStatus) : "unknown",
    amountOwed: duesAmount(row.amountOwed),
    amountPaid: duesAmount(row.amountPaid),
    balance: duesAmount(row.balance),
  }));
  const balances = items.map((item) => item.balance);
  const payableAmount =
    rows.length === 0 || balances.some((value) => value === null || value === undefined)
      ? null
      : balances.reduce<number>((sum, value) => sum + Math.max(0, value ?? 0), 0);
  const paid = items.map((item) => item.amountPaid);
  const totalPaid =
    rows.length === 0 || paid.some((value) => value === null || value === undefined)
      ? null
      : paid.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return {
    data: {
      year,
      items,
      totalPaid: Number.isFinite(totalPaid) ? totalPaid : null,
      history: overview.payments,
    } satisfies MemberDuesSummaryData,
    payableAmount: payableAmount !== null && Number.isFinite(payableAmount) ? payableAmount : null,
  };
}
export async function readMemberDues(ctx: BrcMemberContext, configuredYear?: number) {
  const year = configuredYear ?? (await readMemberCampYear(ctx));
  const [rows, overview] = await Promise.all([getMyDues(ctx), ctx.client.members.paymentOverview()]);
  if (overview.year !== year || rows.some((row) => row.userId !== ctx.claims.profileId || row.year !== year))
    throw new Error("Payment information does not match your camp profile and year.");
  return projectMemberDues(rows, overview, year);
}
