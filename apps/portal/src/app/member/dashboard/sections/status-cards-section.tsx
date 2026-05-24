import Link from "next/link";

import { db } from "@playa-os/db/client";
import {
  documentSignatures,
  documents,
  importantDates,
  memberDuesStatus,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { StatCard } from "@playa-os/portal-ui/ui/stat-card";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { Calendar, CalendarCheck, DollarSign, FileText } from "lucide-react";

export async function StatusCardsSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();
    const today = new Date().toISOString().split("T")[0];

    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [shiftsData, importantDatesData, duesStatusRow, allRequiredDocs, signedDocs] = await Promise.all([
      db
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
      db.query.importantDates.findMany({
        where: and(
          eq(importantDates.year, year),
          eq(importantDates.isVisible, true),
          gte(importantDates.date, today),
          eq(importantDates.orgId, orgId),
        ),
        orderBy: [asc(importantDates.date)],
        limit: 5,
      }),
      db
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, profileId),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
      db.query.documents.findMany({
        where: and(
          inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
          eq(documents.isActive, true),
          eq(documents.orgId, orgId),
          eq(documents.year, year),
        ),
        columns: { id: true },
      }),
      db.query.documentSignatures.findMany({
        where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
        columns: { documentId: true },
      }),
    ]);

    const upcomingShiftCount = shiftsData.length;

    const hasPaid = duesStatusRow?.hasPaidBaseDues === true;

    const nextDate = importantDatesData?.[0] ?? null;
    const dateStr = nextDate
      ? new Date(`${nextDate.date}T00:00:00`).toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        })
      : "None";
    const dateTitle = nextDate?.title ?? "";

    const totalDocs = allRequiredDocs.length;
    const signedDocIds = new Set(signedDocs.map((s) => s.documentId));
    const signedCount = allRequiredDocs.filter((d) => signedDocIds.has(d.id)).length;
    const pendingDocs = totalDocs - signedCount;

    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href="/member/pay-dues">
          <StatCard
            icon={DollarSign}
            label="Dues"
            value={hasPaid ? "Paid" : "Unpaid"}
            sub={hasPaid ? "all set" : "pay now"}
            variant={hasPaid ? "success" : "warning"}
          />
        </Link>

        <Link href="/member/shifts">
          <StatCard icon={Calendar} label="Shifts" value={String(upcomingShiftCount)} sub="upcoming" />
        </Link>

        <StatCard icon={CalendarCheck} label="Next Up" value={dateStr} sub={dateTitle} />

        <Link href="/member/documents">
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
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.statusCards" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
