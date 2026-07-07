import { dbAdmin } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

/**
 * The member's current-year shelter assignment, or null. Swallows DB errors
 * and logs them — a missing assignment must not break the dashboard.
 */
export async function getCurrentShelterAssignment(
  userId: string,
  orgId: string,
  year: number,
): Promise<{ id: string; shelterYear: number | null } | null> {
  try {
    // Filter by `shelters.year` in the WHERE rather than fetching limit(1) and
    // post-checking — the assignment table has no year of its own, so an
    // older-year row could win the limit and hide the current-year one.
    const rows = await dbAdmin
      .select({ id: shelterAssignments.id, shelterYear: shelters.year })
      .from(shelterAssignments)
      .innerJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
      .where(and(eq(shelterAssignments.userId, userId), eq(shelterAssignments.orgId, orgId), eq(shelters.year, year)))
      .limit(1);
    return rows[0] ?? null;
  } catch (err) {
    logError(err, { action: "dashboard.shelterAssignment", userId });
    return null;
  }
}
