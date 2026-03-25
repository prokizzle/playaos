import Link from "next/link";

import { and, asc, eq, gte } from "drizzle-orm";
import { Calendar } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { importantDates, memberDuesStatus, shiftSignups, shifts, shiftTypes } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function StatusCardsSection() {
  try {
    const { profileId, orgId } = await requireOrgContext();
    const year = new Date().getFullYear();
    const today = new Date().toISOString().split("T")[0];

    const [shiftsData, importantDatesData, duesStatusRow] = await Promise.all([
      db
        .select({
          shiftDate: shifts.shiftDate,
          isPublished: shifts.isPublished,
          shiftTypeName: shiftTypes.name,
        })
        .from(shiftSignups)
        .leftJoin(shifts, eq(shiftSignups.shiftId, shifts.id))
        .leftJoin(shiftTypes, eq(shifts.shiftTypeId, shiftTypes.id))
        .where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, orgId)))
        .limit(10),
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
    ]);

    const publishedFutureShifts = (shiftsData ?? [])
      .filter((s) => s.isPublished && s.shiftDate && s.shiftDate >= today)
      .slice(0, 3);

    return (
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Dues Status */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h3 className="font-medium text-sm">Dues</h3>
            <div className="font-bold text-2xl">{duesStatusRow?.hasPaidBaseDues ? "Paid" : "Unpaid"}</div>
            {!duesStatusRow?.hasPaidBaseDues && (
              <Link href="/member/pay-dues" className="link link-primary h-auto p-0 text-sm">
                Pay dues
              </Link>
            )}
          </div>
        </div>

        {/* Shifts */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex flex-row items-center justify-between pb-2">
              <h3 className="font-medium text-sm">Shifts</h3>
              <Calendar className="h-4 w-4 text-base-content/60" />
            </div>
            <div className="font-bold text-2xl">{publishedFutureShifts.length} upcoming</div>
            <Link href="/member/shifts" className="link link-primary h-auto p-0 text-sm">
              View shifts
            </Link>
          </div>
        </div>

        {/* Important Dates */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h3 className="font-medium text-sm">Next Up</h3>
            {importantDatesData && importantDatesData.length > 0 ? (
              <>
                <div className="font-bold text-lg">
                  {new Date(`${importantDatesData[0].date}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </div>
                <p className="text-base-content/60 text-sm">{importantDatesData[0].title}</p>
              </>
            ) : (
              <p className="text-base-content/60 text-sm">No upcoming dates</p>
            )}
          </div>
        </div>
      </div>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.member.statusCards" });
    return null;
  }
}
