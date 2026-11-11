import { and, asc, count, desc, eq, inArray } from "drizzle-orm";

import { dbAdmin } from "../client";
import { menuItems } from "../schema/kitchen";
import { campYears, importantDates, memberCampYears } from "../schema/schema";
import { shelters } from "../schema/shelters";
import { annualRows } from "./annual-rows";

/**
 * Get all years a member has attended (replaces years_attended array).
 *
 * NOTE: This intentionally treats any camp year row as an attended year,
 * regardless of attendance_response, to preserve historical semantics
 * where years_attended was a simple list of years the member camped.
 */
export async function getYearsAttended(userId: string, orgId: string) {
  const rows = await dbAdmin.query.memberCampYears.findMany({
    columns: { year: true },
    where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.orgId, orgId)),
    orderBy: [asc(memberCampYears.year)],
  });

  return rows.map((r) => r.year);
}

/**
 * Camp years for the bookkeeping hub (PLA-1345): every year with its status,
 * plus per-year member and important-date counts.
 */
export async function listCampYearsWithCounts(orgId: string) {
  const years = await dbAdmin.select().from(campYears).where(eq(campYears.orgId, orgId)).orderBy(desc(campYears.year));
  if (years.length === 0) return [];

  const yearInts = years.map((y) => y.year);
  const [memberCounts, dateCounts] = await Promise.all([
    dbAdmin
      .select({ year: memberCampYears.year, count: count() })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), inArray(memberCampYears.year, yearInts)))
      .groupBy(memberCampYears.year),
    dbAdmin
      .select({ year: importantDates.year, count: count() })
      .from(importantDates)
      .where(and(eq(importantDates.orgId, orgId), inArray(importantDates.year, yearInts)))
      .groupBy(importantDates.year),
  ]);

  const memberByYear = new Map(memberCounts.map((row) => [row.year, Number(row.count)]));
  const dateByYear = new Map(dateCounts.map((row) => [row.year, Number(row.count)]));

  return years.map((year) => ({
    ...year,
    memberCount: memberByYear.get(year.year) ?? 0,
    dateCount: dateByYear.get(year.year) ?? 0,
  }));
}

/**
 * Preview counts for the ops-binder export page (PLA-1345), annual path: menu items and shelters are
 * the year's event-less rows (playa-0i3qp.11.100). An event reads `getEventExportPreviewCounts`.
 */
export async function getExportPreviewCounts(orgId: string, year: number) {
  const [members, menus, shelterRows] = await Promise.all([
    dbAdmin
      .select({ count: count() })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year))),
    dbAdmin
      .select({ count: count() })
      .from(menuItems)
      .where(and(eq(menuItems.orgId, orgId), annualRows(menuItems, year))),
    dbAdmin
      .select({ count: count() })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), annualRows(shelters, year))),
  ]);

  return {
    memberCount: Number(members[0]?.count ?? 0),
    menuCount: Number(menus[0]?.count ?? 0),
    shelterCount: Number(shelterRows[0]?.count ?? 0),
  };
}
