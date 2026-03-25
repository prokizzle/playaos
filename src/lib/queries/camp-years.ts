import { and, asc, eq } from "drizzle-orm";

import type { AttendanceResponse as ContractAttendanceResponse } from "@/lib/contracts/attendance";
import { db } from "@/lib/drizzle";
import { memberCampYears } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export type AttendanceResponse = ContractAttendanceResponse;

/**
 * Upsert a member's camp year data.
 * Creates the row if it doesn't exist, merges fields if it does.
 */
export async function upsertCampYear(
  userId: string,
  year: number,
  orgId: string,
  fields: Record<string, unknown> = {},
) {
  const values = {
    userId,
    year,
    orgId,
    ...fields,
    updatedAt: new Date().toISOString(),
  };

  return db
    .insert(memberCampYears)
    .values(values as typeof memberCampYears.$inferInsert)
    .onConflictDoUpdate({
      target: [memberCampYears.userId, memberCampYears.year],
      set: { ...fields, updatedAt: new Date().toISOString() } as Partial<typeof memberCampYears.$inferInsert>,
    });
}

/**
 * Get a member's camp year data for a specific year.
 */
export async function getCampYear(userId: string, year: number, orgId: string) {
  return db.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
  });
}

/**
 * Get all years a member has attended (replaces years_attended array).
 *
 * Non-throwing: returns [] on failure so it won't reject Promise.all callers.
 *
 * NOTE: This intentionally treats any camp year row as an attended year,
 * regardless of attendance_response, to preserve historical semantics
 * where years_attended was a simple list of years the member camped.
 */
export async function getYearsAttended(userId: string, orgId: string): Promise<number[]> {
  try {
    const rows = await db.query.memberCampYears.findMany({
      columns: { year: true },
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.orgId, orgId)),
      orderBy: [asc(memberCampYears.year)],
    });

    return rows.map((r) => r.year);
  } catch (error) {
    logError(error, { action: "getYearsAttended", extra: { userId, orgId } });
    return [];
  }
}

/**
 * Check if a member is attending a given year (replaces is_attending_this_year).
 *
 * A member is considered "attending" only when attendance_response === "attending".
 */
export async function isAttending(userId: string, year: number, orgId: string) {
  const row = await db.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
  });

  return row?.attendanceResponse === "attending";
}
