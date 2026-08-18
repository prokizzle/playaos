import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { cardHover, cn, StatCard, staggerContainer, staggerItem } from "@playaos/ui-kit";
import { and, asc, eq, gte } from "drizzle-orm";
import { Calendar, CalendarCheck, DollarSign, FileText } from "lucide-react";

import { withSectionBoundary } from "../lib/with-section-boundary";
import { resolveActiveYear } from "../queries/active-year";
import { fetchRequiredAndSignedDocs } from "../queries/documents";
import { hasPaidBaseDues } from "../queries/dues";
import { mapPendingDocuments } from "../selectors/pending-documents";

export function StatusCardsSection() {
  return withSectionBoundary("dashboard.member.statusCards", async () => {
    const { profileId, orgId } = await requireOrgContext();
    const today = new Date().toISOString().split("T")[0];
    const { year } = await resolveActiveYear(orgId);

    const [shiftsData, importantDatesData, hasPaid, { required, signed }] = await Promise.all([
      dbAdmin
        .select({
          shiftDate: shifts.shiftDate,
          isPublished: shifts.isPublished,
          shiftTypeName: shiftTypes.name,
        })
        .from(shiftSignups)
        .leftJoin(shifts, eq(shiftSignups.shiftId, shifts.id))
        .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
        .where(
          and(
            eq(shiftSignups.userId, profileId),
            eq(shiftSignups.orgId, orgId),
            eq(shifts.isPublished, true),
            gte(shifts.shiftDate, today),
          ),
        )
        .orderBy(asc(shifts.shiftDate)),
      dbAdmin.query.importantDates.findMany({
        where: and(
          eq(importantDates.year, year),
          eq(importantDates.isVisible, true),
          gte(importantDates.date, today),
          eq(importantDates.orgId, orgId),
        ),
        orderBy: [asc(importantDates.date)],
        limit: 5,
      }),
      hasPaidBaseDues(profileId, orgId, year),
      fetchRequiredAndSignedDocs(profileId, orgId, year),
    ]);

    const upcomingShiftCount = shiftsData.length;
    const { signedCount, totalDocs, pendingDocuments } = mapPendingDocuments(required, signed);
    const pendingDocs = pendingDocuments.length;

    const nextDate = importantDatesData?.[0] ?? null;
    const dateStr = nextDate
      ? new Date(`${nextDate.date}T00:00:00`).toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        })
      : "None";
    const dateTitle = nextDate?.title ?? "";

    return (
      <div className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", staggerContainer)}>
        <Link href="/member/pay-dues" className={cn("block", staggerItem, cardHover)}>
          <StatCard
            icon={DollarSign}
            label="Dues"
            value={hasPaid ? "Paid" : "Unpaid"}
            sub={hasPaid ? "all set" : "pay now"}
            variant={hasPaid ? "success" : "warning"}
          />
        </Link>
        <Link href="/member/shifts" className={cn("block", staggerItem, cardHover)}>
          <StatCard icon={Calendar} label="Shifts" value={String(upcomingShiftCount)} sub="upcoming" />
        </Link>
        <div className={staggerItem}>
          <StatCard icon={CalendarCheck} label="Next Up" value={dateStr} sub={dateTitle} />
        </div>
        <Link href="/member/documents" className={cn("block", staggerItem, cardHover)}>
          <StatCard
            icon={FileText}
            label="Documents"
            value={`${signedCount}/${totalDocs}`}
            sub={pendingDocs > 0 ? `${pendingDocs} pending` : "complete"}
            variant={pendingDocs > 0 ? "info" : "default"}
          />
        </Link>
      </div>
    );
  });
}
