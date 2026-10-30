import { dbAdmin } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema/payments";
import { memberDuesStatus } from "@playa-os/db/schema/views";
import { givebutterWidgets } from "@playa-os/db/schema/webhooks-integrations";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";

/** Missing canonical payment context must never be presented as a paid/zero snapshot. */
export class MemberPaymentsUnavailableError extends Error {
  constructor(message = "Member payment information is unavailable") {
    super(message);
    this.name = "MemberPaymentsUnavailableError";
  }
}

/** Self-service read model; callers supply the verified org/profile, never browser input. */
export async function getMemberPaymentsPage({ orgId, profileId }: { orgId: string; profileId: string }) {
  const active = await getActiveYear(orgId);
  if (!active) throw new MemberPaymentsUnavailableError("No active camp year is configured for payments");
  const year = active.year;
  const [statuses, history, widgets] = await Promise.all([
    dbAdmin
      .select({
        hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
        hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
        ownsRvShelter: memberDuesStatus.ownsRvShelter,
        rvAmperage: memberDuesStatus.rvAmperage,
        rvType: memberDuesStatus.rvType,
        totalPaid: memberDuesStatus.totalPaid,
      })
      .from(memberDuesStatus)
      .where(
        and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.userId, profileId), eq(memberDuesStatus.year, year)),
      )
      .limit(1),
    dbAdmin
      .select({
        id: payments.id,
        amount: payments.amount,
        paymentMethod: payments.paymentMethod,
        paymentStatus: payments.paymentStatus,
        paymentDate: payments.paymentDate,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.userId, profileId)))
      .orderBy(desc(sql`coalesce(${payments.paymentDate}, ${payments.createdAt})`)),
    dbAdmin
      .select({ widgetId: givebutterWidgets.widgetId })
      .from(givebutterWidgets)
      .where(
        and(
          eq(givebutterWidgets.orgId, orgId),
          eq(givebutterWidgets.year, year),
          eq(givebutterWidgets.isActive, true),
          eq(givebutterWidgets.category, "donation"),
          eq(givebutterWidgets.tierKey, "default"),
          isNull(givebutterWidgets.eventId),
        ),
      )
      .limit(1),
  ]);
  const status = statuses[0];
  if (!status) throw new MemberPaymentsUnavailableError("Member dues status is unavailable for the active camp year");
  return {
    year,
    duesStatus: {
      hasPaidBaseDues: status.hasPaidBaseDues ?? false,
      hasPaidRvDues: status.hasPaidRvDues ?? false,
      ownsRvShelter: status.ownsRvShelter ?? false,
      rvAmperage: status.rvAmperage ?? null,
      rvType: status.rvType ?? null,
      totalPaid: Number(status.totalPaid ?? 0),
    },
    payments: history.map(({ createdAt, ...row }) => ({
      ...row,
      amount: Number(row.amount),
      paymentDate: row.paymentDate ?? createdAt,
    })),
    donationWidgetId: widgets[0]?.widgetId ?? null,
  };
}
