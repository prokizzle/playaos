import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { shiftScopeWhere } from "@playa-os/portal-data/shifts/scope";
import { cardHover, cn, StatCard, staggerContainer, staggerItem } from "@playaos/ui-kit";
import { and, asc, eq, gte } from "drizzle-orm";
import { Calendar, CalendarCheck, DollarSign, FileText } from "lucide-react";

import { importantDateScope } from "@/app/admin/kitchen/kitchen-read-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import { withSectionBoundary } from "../lib/with-section-boundary";
import { fetchRequiredAndSignedDocs } from "../queries/documents";
import { hasPaidBaseDues } from "../queries/dues";
import { mapPendingDocuments } from "../selectors/pending-documents";

export function StatusCardsSection({ scope }: { scope: RenderableEventScope }) {
  return withSectionBoundary("dashboard.member.statusCards", async () => {
    const { profileId, orgId } = await requireOrgContext();
    const today = new Date().toISOString().split("T")[0];

    const [shiftsData, importantDatesData, hasPaid, { required, signed }] = await Promise.all([
      dbAdmin
        .select({
          shiftDate: shifts.shiftDate,
          isPublished: shifts.isPublished,
          shiftTypeName: shiftTypes.name,
        })
        .from(shiftSignups)
        .leftJoin(shifts, and(eq(shiftSignups.shiftId, shifts.id), eq(shifts.orgId, orgId)))
        .leftJoin(shiftTypes, and(eq(shifts.shiftTypeId, shiftTypes.id), eq(shiftTypes.orgId, orgId)))
        .where(
          and(
            eq(shiftSignups.userId, profileId),
            eq(shiftSignups.orgId, orgId),
            eq(shifts.isPublished, true),
            gte(shifts.shiftDate, today),
            // Only the rendered scope's shifts: the event's, or the year's event-less ones (/member/shifts' rule).
            shiftScopeWhere({ year: scope.year, eventId: scope.kind === "event" ? scope.event.id : undefined }),
          ),
        )
        .orderBy(asc(shifts.shiftDate)),
      dbAdmin.query.importantDates.findMany({
        where: and(
          eq(importantDates.isVisible, true),
          gte(importantDates.date, today),
          eq(importantDates.orgId, orgId),
          importantDateScope(orgId, scope),
        ),
        orderBy: [asc(importantDates.date)],
        limit: 5,
      }),
      hasPaidBaseDues(profileId, orgId, scope),
      fetchRequiredAndSignedDocs(profileId, orgId, scope),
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
